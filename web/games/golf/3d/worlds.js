// Kulissen der sechs Welten – je eine Fassung für Winter/Silvester (season) und eine fürs ganze Jahr (neutral).
//
// Hier entsteht der Look einer Welt; Bahn und Hindernisse (field.js, obstacles.js) wissen davon nichts.
// Eine Kulisse ausbauen = ihren Eintrag in WORLDS_3D ergänzen; reicht das nicht, baut extra(s) Eigenes
// (s ist die GolfScene: s.mesh, s.instances, s.anim, s.pool, s.rnd, s.hill, s.free).
//   sky, fog      Himmel- und Nebelfarbe
//   hemi, sun     [oben, unten, Stärke] und [Farbe, Stärke]
//   ground(s)     Material des Geländes · hills: gewellt?
//   bed(s)        Belag der Inseln im Feld
//   railSnow      Schneehauben auf den Banden · bulbs: Lichterkette an der Bande · flakes: Schneefall
//   light         Requisite, die leuchtet (Laterne, Kerze) · flicker: Flackern
//   props         [Requisite, Anzahl, Abstand (1 = berühren sich fast), Bereich im Feld]
import * as T from '../../../vendor/three.module.min.js';
import { Builder, X, Z } from './geometry.js';
import { BELOW, DRIFT, RAIL_H } from './field.js';
import { glow, matte } from './materials.js';
import { seeded } from '../render.js';
import { edgeDist, inside, offset } from './shapes.js';
import { PROPS, VARIANTS, propMesh } from './props.js';
import {
  COBBLE_TILE, FIELD_TILE, SLAB_TILE, blobTexture, cobbleTexture, concreteTexture, meadowTexture, plankTexture, skyTexture, slabTexture, snowTexture, snowfieldTexture,
} from './textures.js';

/** Gelände mit Textur; map(pool, baked) malt das Relief mit hinein, wenn es nicht der Shader zeichnet. */
const covered = (key, map, relief) => (s) => matte(s.pool, `Gelände ${key}`, () => ({ map: (baked) => map(s.pool, baked), relief, vertexColors: true }));
const snowfield = (color) => (s) => matte(s.pool, `Gelände ${color}`, () => ({
  map: (baked) => baked && snowfieldTexture(s.pool, color, baked), plain: color, relief: { name: 'schnee', tile: FIELD_TILE, depth: 0.5, step: 2 }, vertexColors: true,
}));
const COBBLES = { name: 'pflaster', tile: COBBLE_TILE, depth: 0.55, step: 2 };
const FLAGSTONES = { name: 'platten', tile: SLAB_TILE, depth: 0.6, step: 2 };
const snowBed = (s) => matte(s.pool, 'Wehe', () => ({ map: snowTexture(s.pool), relief: DRIFT, side: T.DoubleSide }));
const plankBed = (s) => matte(s.pool, 'Planken', () => ({ map: plankTexture(s.pool), side: T.DoubleSide }));
const hedgeBed = (s) => matte(s.pool, 'Hecke', () => ({ map: meadowTexture(s.pool, '#3f8a55', '10,50,30', '170,230,150'), side: T.DoubleSide }));

const WIDE = [-520, -900, 2120, 1240]; // ganze Umgebung
const BACK = [-250, -420, 1850, 110]; // hinter der Bahn
const NIGHT = { hemi: ['#a9bcff', '#2c3768', 0.7], sun: ['#ffe9cf', 2.15], light: 'lamp' };
const WINTER = { ...NIGHT, sky: '#141d45', fog: '#1b2755', railSnow: true, flakes: true, bed: snowBed };
const SUMMER = { ...NIGHT, hemi: ['#b4c6ff', '#2c4a52', 0.85], sun: ['#ffe6c4', 2.2], bed: hedgeBed };
const CELLAR = {
  sky: '#170d0a', fog: '#170d0a', hemi: ['#ffd9ae', '#2a150c', 0.75], sun: ['#ffe2ba', 2.1],
  ground: covered('Keller', (p, baked) => slabTexture(p, 'keller', baked), FLAGSTONES), bed: plankBed, light: 'candle', flicker: true,
  props: [['barrel', 22, 1.05, WIDE], ['crate', 14, 1.05, WIDE]],
};
const HALL = {
  sky: '#171a2e', fog: '#1d2138', hemi: ['#d5dcff', '#343a5c', 0.95], sun: ['#fff0d8', 2.0],
  ground: covered('Halle', concreteTexture), bed: plankBed, light: 'lamp',
};
const CITY = { ...NIGHT, sky: '#12132b', fog: '#1a1b3a', light: 'lamp', bed: hedgeBed };

/** Index = course.world (siehe WORLDS in courses.js). */
export const WORLDS_3D = [
  { // Schneegarten / Garten bei Nacht
    season: { ...WINTER, ground: snowfield('#90a5dc'), hills: true, props: [['fir', 46, 0.86, WIDE], ['rock', 9, 1, WIDE], ['snowman', 3, 1.2, [0, -60, 1600, 1050]]] },
    neutral: { ...SUMMER, sky: '#101c33', fog: '#15283f', ground: covered('Garten', (p) => meadowTexture(p, '#2c5560', '14,36,52', '110,170,150')), hills: true, props: [['tree', 30, 0.95, WIDE], ['flowers', 26, 1, [-300, -200, 1900, 1150]], ['rock', 5, 1, WIDE]] },
  },
  { // Winterdorf / Dorfplatz
    season: { ...WINTER, ground: covered('Pflaster', (p, baked) => cobbleTexture(p, true, baked), COBBLES), bulbs: true, props: [['house', 6, 0.95, [-150, -160, 1750, 110]], ['house', 14, 1, WIDE], ['fir', 12, 1, WIDE]] },
    neutral: { ...SUMMER, sky: '#1a1838', fog: '#242046', ground: covered('Dorfplatz', (p, baked) => cobbleTexture(p, false, baked), COBBLES), bulbs: true, props: [['house', 6, 0.95, [-150, -160, 1750, 110]], ['house', 12, 1, WIDE], ['tree', 14, 1, WIDE]] },
  },
  { // Bergsee
    season: { ...WINTER, ground: snowfield('#86a6d8'), hills: true, props: [['rock', 18, 1, WIDE], ['fir', 34, 0.86, WIDE]] },
    neutral: { ...SUMMER, sky: '#122544', fog: '#1b3558', ground: covered('Ufer', (p) => meadowTexture(p, '#3f6678', '20,44,70', '150,190,190')), hills: true, props: [['rock', 20, 1, WIDE], ['fir', 34, 0.86, WIDE]] },
  },
  { // Stadt bei Nacht
    season: { ...CITY, railSnow: true, flakes: true, bed: snowBed, ground: covered('Gehweg verschneit', (p) => slabTexture(p, 'stadtschnee')), props: [['tower', 9, 0.95, BACK], ['tower', 12, 1, WIDE], ['fir', 10, 1, WIDE]] },
    neutral: { ...CITY, ground: covered('Gehweg', (p) => slabTexture(p, 'stadt')), props: [['tower', 9, 0.95, BACK], ['tower', 12, 1, WIDE], ['tree', 12, 1, WIDE]] },
  },
  { season: CELLAR, neutral: CELLAR }, // Sektkeller / Weinkeller
  { // Feuerwerksfabrik / Werkstatt
    season: { ...HALL, winterProps: true, props: [['chest', 24, 1.05, WIDE], ['bench', 7, 1, WIDE], ['reel', 6, 1.05, WIDE]] },
    neutral: { ...HALL, winterProps: false, props: [['bench', 10, 1, WIDE], ['chest', 16, 1.05, WIDE], ['reel', 10, 1.05, WIDE]] },
  },
];

export const worldLook = (course, season) => WORLDS_3D[course.world ?? 0][season ? 'season' : 'neutral'];

const GROUND_DROP = 30; // Gelände liegt so weit unter der Bahn

/** Höhe des Geländes: nahe der Bahn folgt es ihr, weiter weg wird es (je nach Welt) hügelig. */
function terrain(s) {
  const base = (x, y) => s.height(x, y) - GROUND_DROP;
  if (!s.world.hills) return base;
  const q = [s.rnd() * 9, s.rnd() * 9, s.rnd() * 9];
  return (x, y) => {
    let d = Infinity;
    for (const a of s.areas) d = Math.min(d, inside(x, y, a) ? 0 : edgeDist(x, y, a));
    const k = Math.min(1, Math.max(0, (d - 50) / 180));
    return base(x, y) + k * (16 * Math.sin(x / 130 + q[0]) * Math.cos(y / 110 + q[1]) + 9 * Math.sin(x / 47 + y / 61 + q[2]) + 8);
  };
}

/**
 * Gelände. Der Lichtkegel jeder Laterne ist in die Eckfarben gerechnet (kostet beim Zeichnen nichts); die Laternen, die
 * auf dieser Stufe wirklich leuchten, sind ausgenommen.
 * @param {T.Vector3[]} painted Lichter, die nur gemalt sind
 */
function ground(s, painted) {
  const [nx, ny] = [84, 64];
  const warm = new T.Color(LAMP.color).lerp(new T.Color('#ffffff'), 0.25); // hell beleuchtet wirkt es weniger satt
  const lit = (x, y, z) => {
    let q = 0;
    for (const p of painted) {
      const up = p.y - y;
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2 + up * up;
      const fade = Math.max(0, 1 - (d2 / LAMP.reach ** 2) ** 2);
      q += ((LAMP.power / d2) * fade * fade * up) / Math.sqrt(d2);
    }
    const k = Math.min(4, q / 1.9); // 1,9: so hell ist der Boden ohne Laterne etwa
    return [1 + warm.r * k, 1 + warm.g * k, 1 + warm.b * k];
  };
  const [x0, y0, w, h] = [-1100, -1700, 3800, 3400];
  const g = new Builder();
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + (w * i) / nx;
      const y = y0 + (h * j) / ny;
      const up = s.hill(x, y);
      g.vertex(X(x), up, Z(y), x, y, lit(X(x), up, Z(y)));
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      g.quad(a, a + nx + 1, a + nx + 2, a + 1);
    }
  }
  s.mesh(g.build(), s.world.ground(s), { cast: false, order: BELOW.ground });
}

function lights(s) {
  const { sky, fog, hemi, sun } = s.world;
  s.root.background = new T.Color(sky);
  s.root.fog = new T.Fog(fog, 1900, 3900);
  if (s.quality.physical) s.root.environment = skyTexture(s.pool);
  s.root.add(new T.HemisphereLight(hemi[0], hemi[1], hemi[2]));
  s.sun.aim(X((s.box.x0 + s.box.x1) / 2), Z((s.box.y0 + s.box.y1) / 2), sun[0], sun[1]);
  s.root.add(s.sun.light, s.sun.light.target);
}

/** Ist hier Platz? Requisiten stehen nie auf der Bahn und verdecken sie aus Sicht der Kamera nicht. */
function isFree(s, x, y, rad, h) {
  if (s.areas.some((a) => inside(x, y, a) || edgeDist(x, y, a) < rad + 38)) return false;
  for (let k = 20; k < h * 1.12; k += 20) {
    if (s.areas.some((a) => inside(x, y - k, a) || inside(x - rad * 0.6, y - k, a) || inside(x + rad * 0.6, y - k, a))) return false;
  }
  const b = s.box;
  if (s.course.rooms && x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return false; // Zwischenraum getrennter Räume bleibt frei
  // Ventilatoren stehen direkt an der Bande
  return !(s.course.zones ?? []).some((z) => z.type === 'wind' && x > z.poly[0][0] - rad && x < z.poly[1][0] + rad && edgeDist(x, y, s.areas[0]) < rad + 100);
}

function scatter(s) {
  const r = s.rnd;
  const items = [];
  const clash = (x, y, rad, gap) => items.some((o) => Math.hypot(o.x - x, o.y - y) < (o.rad + rad) * gap);
  // Lichter zuerst, nah an der Bahn und weit auseinander
  const lampKind = s.world.light;
  const near = [s.box.x0 - 170, s.box.y0 - 170, s.box.x1 + 170, s.box.y1 + 190];
  for (let i = 0, k = 0; i < 400 && k < 4; i++) {
    const x = near[0] + r() * (near[2] - near[0]);
    const y = near[1] + r() * (near[3] - near[1]);
    if (!isFree(s, x, y, 14, PROPS[lampKind].h * 0.8) || items.some((o) => Math.hypot(o.x - x, o.y - y) < 520)) continue;
    items.push({ kind: lampKind, x, y, size: 1, rad: 24, turn: 0, v: 0 });
    k++;
  }
  for (const [kind, count, gap, [x0, y0, x1, y1]] of s.world.props) {
    const p = PROPS[kind];
    for (let i = 0, k = 0; i < count * 40 && k < count; i++) {
      const x = x0 + r() * (x1 - x0);
      const y = y0 + r() * (y1 - y0);
      const size = 0.72 + r() * 0.6;
      if (!isFree(s, x, y, p.rad * size, p.h * size) || clash(x, y, p.rad * size, gap)) continue;
      const spin = r() * Math.PI * 2;
      items.push({ kind, x, y, size, rad: p.rad * size, turn: p.facing ? (spin - Math.PI) * 0.12 : spin, v: Math.floor(r() * VARIANTS) });
      k++;
    }
  }
  return items;
}

function place(s, items) {
  const groups = new Map();
  for (const it of items) {
    const key = `${it.kind}${it.v}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  for (const list of groups.values()) {
    const [{ kind, v }] = list;
    const [g, m] = propMesh(s.pool, kind, v, s.world.winterProps ?? s.season);
    const o = s.instances(g, m, list.length, { cast: PROPS[kind].shadow !== false, shared: true });
    list.forEach((it, i) => o.setMatrixAt(i, s.matrix(X(it.x), s.hill(it.x, it.y) - 2, Z(it.y), it.turn, it.size, it.size)));
  }
}

const LAMP = { color: '#ff9d45', power: 60000, reach: 700 };
/**
 * Lichtscheine an allen Laternen; wirklich leuchten nur so viele, wie die Grafikstufe erlaubt.
 * @returns {T.Vector3[]} die Lichter der übrigen
 */
function lampLight(s, items) {
  const lamps = items.filter((it) => PROPS[it.kind].light);
  if (!lamps.length) return [];
  const g = new T.BufferGeometry();
  const spots = lamps.map((it) => new T.Vector3(X(it.x), s.hill(it.x, it.y) + PROPS[it.kind].light, Z(it.y)));
  g.setFromPoints(spots);
  s.pool.add(g);
  const m = s.pool.get('Lampenschein', () => new T.PointsMaterial({ map: blobTexture(s.pool), color: '#ffae5a', size: 190, transparent: true, opacity: 0.36, blending: T.AdditiveBlending, depthWrite: false }));
  s.root.add(new T.Points(g, m));
  // die Laterne, die der Bahnmitte am nächsten steht, wirft echtes Licht
  const mid = [(s.box.x0 + s.box.x1) / 2, (s.box.y0 + s.box.y1) / 2];
  const order = lamps.map((it, i) => ({ i, d: Math.hypot(it.x - mid[0], it.y - mid[1]) })).sort((a, b) => a.d - b.d);
  for (let k = 0; k < s.quality.lights; k++) {
    const { power } = LAMP;
    const l = new T.PointLight(LAMP.color, order[k] ? power : 0, LAMP.reach, 2); // Anzahl bleibt je Stufe gleich (sonst übersetzt three.js neu)
    if (order[k]) l.position.copy(spots[order[k].i]);
    s.root.add(l);
    if (s.world.flicker) s.anim((t) => { l.intensity = power * (1 + 0.07 * Math.sin(t * 11) + 0.05 * Math.sin(t * 17)); });
  }
  return order.slice(s.quality.lights).map(({ i }) => spots[i]);
}

/** Lichterkette auf der inneren Kante der Bande samt farbigem Schein. */
function bulbs(s) {
  const colors = ['#ffc45c', '#ff6a50', '#6cc6ff', '#ffe9b8'].map((c) => new T.Color(c));
  const spots = [];
  for (const area of s.areas) {
    const ring = offset(area, 5);
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 58);
      for (let k = 0; k < n; k++) spots.push([p[0] + ((q[0] - p[0]) * (k + 0.5)) / n, p[1] + ((q[1] - p[1]) * (k + 0.5)) / n]);
    });
  }
  const m = s.pool.get('Birnen', () => new T.MeshBasicMaterial({ toneMapped: false }));
  const mesh = s.instances(new T.SphereGeometry(4.6, 10, 8), m, spots.length, { cast: false, recv: false });
  const halo = new Builder();
  spots.forEach(([x, y], i) => {
    const c = colors[i % colors.length];
    const h = s.height(x, y) + RAIL_H;
    mesh.setMatrixAt(i, s.matrix(X(x), h + 4, Z(y), 0, 1, 1));
    mesh.setColorAt(i, c);
    const v = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([u, w]) => halo.vertex(X(x) + u * 34, h + 1.5, Z(y) + w * 34, (u + 1) / 2, (w + 1) / 2, [c.r, c.g, c.b]));
    halo.quad(v[0], v[1], v[2], v[3]);
  });
  s.mesh(halo.build(), glow(s.pool, 'Birnen', { vertexColors: true, opacity: 0.55 }), { cast: false, recv: false });
}

function snowfall(s) {
  const n = s.quality.flakes;
  const r = seeded(s.no + 7); // eigener Zufall: die Flockenzahl der Stufe soll nichts anderes verschieben
  const pos = new Float32Array(n * 3);
  const flakes = Array.from({ length: n }, () => [r(), r(), r(), 0.5 + r()]);
  const g = s.pool.add(new T.BufferGeometry());
  g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  const m = s.pool.get('Flocken', () => new T.PointsMaterial({ map: blobTexture(s.pool), color: '#ffffff', size: 11, transparent: true, opacity: 0.85, depthWrite: false }));
  const o = new T.Points(g, m);
  o.frustumCulled = false;
  s.root.add(o);
  s.snowfall = o;
  s.anim((t) => {
    if (!o.visible) return;
    flakes.forEach((f, i) => {
      pos[i * 3] = -1100 + 2200 * ((f[0] + 0.012 * Math.sin(t * 0.7 + i)) % 1);
      pos[i * 3 + 1] = 620 * (1 - ((f[1] + t * 0.05 * f[3]) % 1)) - 20;
      pos[i * 3 + 2] = -800 + 1650 * f[2];
    });
    g.attributes.position.needsUpdate = true;
  });
}

export function buildWorld(s) {
  lights(s);
  s.hill = terrain(s);
  s.free = (x, y, rad, h) => isFree(s, x, y, rad, h);
  const items = scatter(s);
  place(s, items);
  ground(s, lampLight(s, items));
  if (s.world.bulbs) bulbs(s);
  if (s.world.flakes) snowfall(s);
  s.world.extra?.(s);
}

