// Requisiten der Kulissen. Jede liefert ein Netz (Eckfarben) und steht mehrfach als Instanz in der Landschaft.
// Form: name → { rad, h, build(variante, winter) → Teile, material, shadow }.  rad/h: Platzbedarf und Höhe.
import * as T from '../../../vendor/three.module.min.js';
import { seeded } from '../render.js';
import { Builder, ball, box, lathe, merge, rgb, tube } from './geometry.js';
import { lacquered, painted, paintedFacets, paintedWood } from './materials.js';
import { barrelParts } from './obstacles.js';
import { TAU } from './shapes.js';

const SNOW = '#eef5ff';
const LIT = [5, 2.9, 1.1]; // Fensterlicht: heller als weiß, leuchtet auch im Schatten
const DARK = '#2a2c3c';

const mix = (a, b, k) => {
  const p = rgb(a);
  const q = rgb(b);
  return p.map((v, i) => v + (q[i] - v) * Math.max(0, Math.min(1, k)));
};

function fir(v, winter) {
  const r = seeded(v * 5 + 2);
  const parts = [[tube(9, 7, 34, 0, -3, 0, 8), '#4a2e1c']];
  const LAYERS = 6;
  const N = 22;
  for (let i = 0; i < LAYERS; i++) {
    const f = 1 - i / LAYERS;
    const radius = 10 + 54 * f;
    const h = 34 + 24 * f;
    const y0 = 24 + i * 25;
    const g = new Builder();
    const tip = g.vertex(0, y0 + h, 0);
    const phase = r() * 3;
    for (const [k, y] of [[0.45, 0.62], [0.8, 0.26], [1, 0]]) {
      for (let a = 0; a < N; a++) {
        const jag = a % 2 ? 0.72 : 1;
        const q = radius * k * (k > 0.7 ? jag : 0.9) * (0.92 + r() * 0.16);
        const an = (a / N) * TAU + phase;
        g.vertex(Math.cos(an) * q, y0 + h * y - (k === 1 && jag === 1 ? 6 : 0), Math.sin(an) * q);
      }
    }
    for (let a = 0; a < N; a++) {
      const b = (a + 1) % N;
      g.index.push(tip, 1 + b, 1 + a);
      for (let m = 0; m < 2; m++) {
        const p = 1 + m * N;
        g.quad(p + a, p + b, p + N + b, p + N + a);
      }
    }
    const green = winter ? `hsl(156,44%,${20 + i * 2.6}%)` : `hsl(${146 + v * 6},46%,${17 + i * 2.8}%)`;
    const light = winter ? SNOW : '#6fae6a';
    parts.push([g.build(), (x, y, z) => {
      const e = Math.hypot(x, z) / radius;
      const k = Math.sin(x * 1.7 + v * 3) * Math.cos(z * 1.3 + i) * 0.5 + 0.5;
      const edge = winter ? (e < 0.5 ? 0.95 : e < 0.8 ? 0.5 : 0.12) : e > 0.8 ? 0.4 : 0.12;
      return mix(green, light, edge * (0.3 + k));
    }]);
  }
  return parts;
}

function tree(v) {
  const r = seeded(v * 11 + 3);
  const parts = [[tube(9, 6, 52, 0, -4, 0, 8), '#5a3a24']];
  for (const [x, y, z, q] of [[0, 92, 0, 40], [-26, 74, 10, 27], [24, 78, -8, 29], [4, 72, 24, 26]]) {
    const g = new T.IcosahedronGeometry(q, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.12 * Math.sin(p.getX(i) * 0.3 + v) * Math.cos(p.getZ(i) * 0.27 + p.getY(i) * 0.2);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.92, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    const tone = 26 + r() * 6;
    parts.push([g.translate(x, y, z), (px, py, pz, ny) => mix(`hsl(${120 + v * 14},38%,${tone}%)`, '#a5cf74', ny * 0.35 + 0.1)]);
  }
  return parts;
}

function rock(v, winter) {
  const g = new T.IcosahedronGeometry(40, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.16 * Math.sin(x * 0.09 + v * 2) * Math.cos(z * 0.08 + v) + 0.09 * Math.sin(y * 0.2 + x * 0.12);
    p.setXYZ(i, x * k * 1.15, Math.max(-6, y * k * 0.78), z * k);
  }
  g.computeVertexNormals();
  return [[g, (x, y, z, ny) => (ny > 0.62 ? (winter ? '#f2f7ff' : '#8f9a86') : ny > 0.45 ? (winter ? '#b9c6e0' : '#82889a') : '#6d7188')]];
}

function house(v, winter) {
  const [w, d, h, roof] = [190, 150, 76, 74];
  const wall = ['#c98a5a', '#a75b48', '#8d86a8'][v];
  const gable = new T.Shape([[-d / 2, h], [d / 2, h], [0, h + roof]].map(([x, y]) => new T.Vector2(x, y)));
  const parts = [[box(w, h, d), wall], [new T.ExtrudeGeometry(gable, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-w / 2, 0, 0), wall]];
  const pitch = Math.atan2(roof, d / 2);
  const slope = Math.hypot(roof, d / 2) + 18;
  for (const side of [1, -1]) {
    const slab = (thick, y, color, grow) => parts.push([new T.BoxGeometry(w + 26 + grow, thick, slope + grow).rotateX(side * pitch).translate(0, h + 33 + y, side * (d / 4 + 4)), color]);
    slab(7, 0, winter ? '#5c2f2a' : ['#8a3f34', '#5b4a6e', '#7a4a34'][v], 0);
    if (winter) slab(12, 9, '#f3f8ff', -5);
    for (const k of [-58, 0, 58]) if (k || side < 0) parts.push([box(30, 34, 3, k, 23, (side * d) / 2 + side), LIT]);
  }
  parts.push([box(24, 62, 24, 48, h + 35, -26), '#7c4138'], [box(28, 9, 28, 48, h + 95, -26), winter ? '#f3f8ff' : '#5f322b'], [box(30, 54, 4, 0, 0, d / 2 + 1), '#4b2b20']);
  return parts;
}

/** Hochhaus mit erleuchteten Fenstern, Höhe je Variante. */
function tower(v, winter) {
  const r = seeded(v * 17 + 5);
  const [w, d, h] = [[120, 110, 190], [150, 110, 150], [104, 104, 235]][v];
  const parts = [[box(w, h, d), ['#3b3a63', '#4a3f66', '#2f3a62'][v]], [box(w + 10, 8, d + 10, 0, h), winter ? '#e9f0ff' : '#23223f'], [box(26, 22, 26, w * 0.2, h + 8, 0), '#55527e']];
  const cols = Math.floor((w - 16) / 26);
  const rows = Math.floor((h - 30) / 30);
  for (const side of [1, -1]) {
    for (let i = 0; i < cols; i++) {
      for (let k = 0; k < rows; k++) parts.push([box(14, 17, 2, (i - (cols - 1) / 2) * 26, 20 + k * 30, (side * d) / 2), r() < 0.55 ? LIT : '#1b1b38']);
    }
  }
  return parts;
}

const crate = (v) => {
  const parts = [[box(110, 6, 78), '#8f623a']];
  for (const s of [-1, 1]) {
    for (const y of [8, 28]) parts.push([box(110, 15, 5, 0, y, s * 37), '#b07f4c'], [box(5, 15, 78, s * 53, y, 0), '#a37443']);
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      const wine = (i * 3 + j + v) % 4 === 0;
      const [x, z] = [-39 + i * 26, -24 + j * 24];
      parts.push([lathe([[0, 6], [10, 6], [10.5, 40], [4, 54], [3.6, 70], [0, 70]], 10).translate(x, 0, z), wine ? '#6d1f30' : '#2c6b48', 0.6], [tube(4.6, 4.6, 15, x, 57, z, 8), '#f0c04a', 0.9]);
    }
  }
  return parts;
};

/** Geschlossene Holzkiste; in der Feuerwerksfabrik schauen Raketen heraus. */
function chest(v, winter) {
  const [w, h, d] = [[84, 62, 72], [110, 50, 70], [70, 74, 70]][v];
  const parts = [[box(w - 4, h - 2, d - 4), '#a97443']];
  for (const s of [-1, 1]) {
    for (const y of [0, h - 11]) parts.push([box(w, 11, 3, 0, y, s * (d / 2 - 1)), '#7d5230'], [box(3, 11, d, s * (w / 2 - 1), y, 0), '#7d5230']);
    for (const x of [-w / 2 + 6, w / 2 - 6]) parts.push([box(11, h, 3, x, 0, s * (d / 2 - 0.5)), '#8d5f38']);
  }
  if (winter) {
    for (let i = 0; i < 6; i++) {
      const [x, z] = [(-1 + (i % 3)) * w * 0.27, (i < 3 ? -1 : 1) * d * 0.2];
      const color = ['#e8473f', '#2ed3e6', '#ffd23f', '#b38cff', '#3fbf7f', '#ff8a3d'][(i + v) % 6];
      parts.push([tube(8, 8, 34, x, h - 6, z, 10), color], [new T.ConeGeometry(10.5, 18, 10).translate(x, h + 37, z), '#fff4dc']);
    }
  } else parts.push([box(w * 0.5, 1, 9, 0, h - 1.5, 0), '#e8473f']);
  return parts;
}

const reel = () => [
  [new T.CylinderGeometry(46, 46, 8, 22).rotateX(Math.PI / 2).translate(0, 46, -24), '#b9854f'],
  [new T.CylinderGeometry(46, 46, 8, 22).rotateX(Math.PI / 2).translate(0, 46, 24), '#c9945c'],
  [new T.CylinderGeometry(30, 30, 42, 20).rotateX(Math.PI / 2).translate(0, 46, 0), '#d9553f'],
  [new T.CylinderGeometry(9, 9, 60, 12).rotateX(Math.PI / 2).translate(0, 46, 0), '#4a4d5c'],
];

const bench = () => {
  const parts = [[box(170, 9, 74, 0, 58), '#c08a52']];
  for (const x of [-74, 74]) for (const z of [-28, 28]) parts.push([box(11, 58, 11, x, 0, z), '#7d5230']);
  parts.push([box(150, 6, 60, 0, 14), '#8d5f38'], [box(38, 17, 26, -44, 67, 4), '#d9553f'], [box(20, 5, 8, -44, 84, 4), '#2a2c3c'], [tube(11, 11, 20, 10, 67, -14, 12), '#8a8fa8'], [box(54, 3, 7, 40, 67, 12).rotateY(0.1), '#c9cde4'], [ball(8, 62, 75, -12, 10, 8), '#ffd23f']);
  return parts;
};

const flowers = (v) => {
  const r = seeded(v * 7 + 1);
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU;
    const q = r() * 26;
    const h = 12 + r() * 12;
    parts.push([tube(1.2, 1, h, Math.cos(a) * q, 0, Math.sin(a) * q, 5), '#4c8a4a'], [ball(5.4, Math.cos(a) * q, h + 2, Math.sin(a) * q, 7, 5), [['#ff8fb0', '#ffd23f'], ['#b38cff', '#fff4dc'], ['#ff7a5c', '#ffd9a0']][v][i % 2]]);
  }
  return parts;
};

const snowman = () => [
  [ball(28, 0, 22, 0), SNOW], [ball(20, 0, 58, 0), SNOW], [ball(14, 0, 84, 0), SNOW],
  [new T.ConeGeometry(3, 16, 8).rotateX(Math.PI / 2).translate(0, 84, 20), '#ff8a3d'],
  [ball(2.2, -5, 89, 12, 6, 5), DARK], [ball(2.2, 5, 89, 12, 6, 5), DARK],
  [tube(16, 16, 3, 0, 94, 0, 16), DARK], [tube(10, 10, 18, 0, 97, 0, 16), DARK],
  [new T.TorusGeometry(15, 4, 6, 18).rotateX(Math.PI / 2).translate(0, 71, 0), '#e8473f'],
];

const lamp = (v, winter) => [
  [tube(5, 3.4, 62, 0, 0, 0, 10), DARK], [tube(12, 9, 8, 0, 0, 0, 10), DARK],
  [tube(9, 13, 24, 0, 62, 0, 6), [7, 4.4, 1.8]], [tube(15, 15, 3, 0, 84, 0, 6), DARK],
  [new T.ConeGeometry(19, 13, 6).translate(0, 92, 0), winter ? '#f3f7ff' : '#3a3d55'],
];

const candle = () => [
  [lathe([[0, 0], [22, 0], [24, 5], [20, 6], [0, 6]], 20), '#c39243', 0.9],
  [tube(10, 9, 32, 0, 6, 0, 16), [1.5, 1.15, 0.7]],
  [lathe([[0, 38], [3.4, 43], [2.4, 50], [0, 58]], 10), [8, 5, 1.8]],
];

export const PROPS = {
  fir: { rad: 60, h: 180, parts: fir, material: paintedFacets },
  tree: { rad: 56, h: 130, parts: tree, material: paintedFacets },
  rock: { rad: 46, h: 48, parts: rock, material: paintedFacets },
  house: { rad: 118, h: 190, parts: house, facing: true },
  tower: { rad: 92, h: 235, parts: tower, facing: true },
  barrel: { rad: 46, h: 92, parts: () => barrelParts(44, 92), material: paintedWood },
  crate: { rad: 60, h: 66, parts: crate, material: lacquered },
  chest: { rad: 58, h: 100, parts: chest },
  reel: { rad: 54, h: 92, parts: reel },
  bench: { rad: 96, h: 92, parts: bench, facing: true },
  flowers: { rad: 30, h: 26, parts: flowers, shadow: false },
  snowman: { rad: 30, h: 112, parts: snowman, facing: true },
  lamp: { rad: 24, h: 98, parts: lamp, shadow: false, facing: true, light: 78 },
  candle: { rad: 24, h: 58, parts: candle, shadow: false, light: 50, material: lacquered },
};
export const VARIANTS = 3;

/** Netz und Material einer Requisite (geteilt über den Vorrat). */
export function propMesh(pool, kind, variant, winter) {
  const p = PROPS[kind];
  return [pool.get(`requisite ${kind} ${variant} ${winter}`, () => merge(p.parts(variant, winter))), (p.material ?? painted)(pool)];
}

