// Die sechs Welten – je eine Fassung für Winter/Silvester (season) und eine fürs ganze Jahr (neutral).
//
// Hier steht der Farb- und Lichtcharakter einer Welt. Was wo steht, planen die Anordnungen in sets.js; gebaut wird mit
// stage.js aus den Requisiten in props*.js. Bahn und Hindernisse (field.js, obstacles.js) wissen davon nichts.
//   sky, fog      Himmel- und Nebelfarbe
//   hemi, sun     [oben, unten, Stärke] und [Farbe, Stärke]
//   ground(s)     Material des Geländes · hills: gewellt?
//   bed(s)        Belag der Inseln im Feld
//   railSnow      Schneehauben auf den Banden · bulbs: Lichterkette an der Bande · flakes: Schneefall
//   flicker       Kerzenlicht flackert
import * as T from '../../../vendor/three.module.min.js';
import { Builder, X, Z } from './geometry.js';
import { DRIFT, RAIL_H } from './field.js';
import { glow, matte } from './materials.js';
import { seeded } from '../render.js';
import { NUMBER, SETS } from './sets.js';
import { offset } from './shapes.js';
import { Stage } from './stage.js';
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

const NIGHT = { hemi: ['#a9bcff', '#2c3768', 0.7], sun: ['#ffe9cf', 2.15] };
const WINTER = { ...NIGHT, sky: '#141d45', fog: '#1b2755', railSnow: true, flakes: true, bed: snowBed };
const SUMMER = { ...NIGHT, hemi: ['#b4c6ff', '#2c4a52', 0.95], sun: ['#ffe6c4', 2.2], bed: hedgeBed };
const CELLAR = {
  sky: '#170d0a', fog: '#1d120e', hemi: ['#ffd9ae', '#3a2216', 0.85], sun: ['#ffe2ba', 2.1],
  ground: covered('Keller', (p, baked) => slabTexture(p, 'keller', baked), FLAGSTONES), bed: plankBed, flicker: true,
};
const HALL = {
  sky: '#171a2e', fog: '#1d2138', hemi: ['#d5dcff', '#343a5c', 0.95], sun: ['#fff0d8', 2.0],
  ground: covered('Halle', concreteTexture), bed: plankBed,
};
const CITY = { ...NIGHT, hemi: ['#b9c4ff', '#3a3f6a', 0.95], sky: '#12132b', fog: '#1f2146', bed: hedgeBed };

/** Index = course.world (siehe WORLDS in courses.js). */
export const WORLDS_3D = [
  { // Schneegarten / Garten bei Nacht
    season: { ...WINTER, ground: snowfield('#8398cc'), hills: true },
    neutral: { ...SUMMER, sky: '#101c33', fog: '#1d3547', ground: covered('Garten', (p) => meadowTexture(p, '#578470', '30,62,58', '140,178,140')), hills: true },
  },
  { // Winterdorf / Dorfplatz
    season: { ...WINTER, ground: covered('Pflaster', (p, baked) => cobbleTexture(p, true, baked), COBBLES), bulbs: true },
    neutral: { ...SUMMER, sky: '#1a1838', fog: '#242046', ground: covered('Dorfplatz', (p, baked) => cobbleTexture(p, false, baked), COBBLES), bulbs: true },
  },
  { // Bergsee
    season: { ...WINTER, ground: snowfield('#8098c6'), hills: true },
    neutral: { ...SUMMER, sky: '#122544', fog: '#21405c', ground: covered('Ufer', (p) => meadowTexture(p, '#66877b', '34,62,68', '166,192,168')), hills: true },
  },
  { // Stadt bei Nacht
    season: { ...CITY, railSnow: true, flakes: true, bed: snowBed, ground: covered('Gehweg verschneit', (p) => slabTexture(p, 'stadtschnee')) },
    neutral: { ...CITY, ground: covered('Gehweg', (p) => slabTexture(p, 'stadt')) },
  },
  { season: CELLAR, neutral: CELLAR }, // Sektkeller / Weinkeller
  { season: HALL, neutral: HALL }, // Feuerwerksfabrik / Werkstatt
];

export const worldLook = (course, season) => WORLDS_3D[course.world ?? 0][season ? 'season' : 'neutral'];

function lights(s) {
  const { sky, fog, hemi, sun } = s.world;
  s.root.background = new T.Color(sky);
  s.root.fog = new T.Fog(fog, 1900, 3900);
  if (s.quality.physical) s.root.environment = skyTexture(s.pool);
  s.root.add(new T.HemisphereLight(hemi[0], hemi[1], hemi[2]));
  s.sun.aim(X((s.box.x0 + s.box.x1) / 2), Z((s.box.y0 + s.box.y1) / 2), sun[0], sun[1]);
  s.root.add(s.sun.light, s.sun.light.target);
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
  const stage = (s.stage = new Stage(s));
  stage.winter = s.season;
  SETS[s.course.world ?? 0](stage, NUMBER[s.course.name] ?? 0, s.season);
  stage.raise();
  if (s.world.bulbs) bulbs(s);
  if (s.world.flakes) snowfall(s);
}
