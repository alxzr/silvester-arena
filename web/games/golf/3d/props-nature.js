// Requisiten für draußen: Garten und Bergsee (Aufbau eines Eintrags: siehe props.js).
import * as T from '../../../vendor/three.module.min.js';
import { seeded } from '../render.js';
import { Builder, ball, blob, box, mix, tube } from './geometry.js';
import { TAU } from './shapes.js';

export const SNOW = '#e6eefc';
export const LIT = [5, 2.9, 1.1]; // Fensterlicht: heller als weiß, leuchtet auch im Schatten
export const DARK = '#2a2c3c';
export const WOOD = '#8a5f3c';
const PLANK = '#a5744a';
const STONE = '#7b7f92';

/** Kantig schattiert: jedes Dreieck bekommt seine eigene Normale. */
export function facet(g) {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}
export const cone = (r, h, x = 0, y = 0, z = 0, n = 12) => new T.ConeGeometry(r, h, n).translate(x, y + h / 2, z);
/** Satteldach samt Giebeln über einem Kasten w × d; First längs x (along) oder längs z. */
export function gable(w, d, h, roof, { wall, tiles, snow = false, along = true, eave = 12 }) {
  const [length, depth] = along ? [w, d] : [d, w];
  const shape = new T.Shape([[-depth / 2, 0], [depth / 2, 0], [0, roof]].map(([x, y]) => new T.Vector2(x, y)));
  const turn = (g) => (along ? g : g.rotateY(Math.PI / 2));
  const parts = [[turn(new T.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-length / 2, h, 0)), wall]];
  const pitch = Math.atan2(roof, depth / 2);
  const slope = Math.hypot(roof, depth / 2) + eave;
  for (const side of [1, -1]) {
    const slab = (thick, up, grow, color) => parts.push([turn(new T.BoxGeometry(length + eave * 1.6 + grow, thick, slope + grow)
      .rotateX(side * pitch).translate(0, h + roof / 2 + up, side * (depth / 4 + eave * 0.24))), color]);
    slab(6, 2, 0, tiles);
    if (snow) slab(9, 9, -6, SNOW);
  }
  return parts;
}
/** Fenster mit Rahmen in der Vorderwand. */
export const pane = (x, y, z, w = 24, h = 28, on = true) => [[box(w + 7, h + 7, 2, x, y - 3.5, z), '#4a3a34'], [box(w, h, 2, x, y, z + 1), on ? LIT : '#2b2f4c'], [box(2, h, 2, x, y, z + 2), '#4a3a34']];

function fir(v, winter) {
  const r = seeded(v * 5 + 2);
  const parts = [[tube(9, 7, 34, 0, -3, 0, 6), '#4a2e1c']];
  const [LAYERS, N] = [5, 16];
  for (let i = 0; i < LAYERS; i++) {
    const f = 1 - i / LAYERS;
    const radius = 10 + 54 * f;
    const h = 38 + 26 * f;
    const y0 = 24 + i * 30;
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
    const green = winter ? `hsl(158,34%,${17 + i * 2.6}%)` : `hsl(${152 + v * 7},32%,${20 + i * 3}%)`;
    const light = winter ? SNOW : '#5f9474';
    parts.push([facet(g.build()), (x, y, z) => {
      const e = Math.hypot(x, z) / radius;
      const k = Math.sin(x * 1.7 + v * 3) * Math.cos(z * 1.3 + i) * 0.5 + 0.5;
      const edge = winter ? (e < 0.5 ? 0.85 : e < 0.8 ? 0.45 : 0.1) : e > 0.8 ? 0.4 : 0.12;
      return mix(green, light, edge * (0.3 + k));
    }]);
  }
  return parts;
}

/** Laubkugel, unregelmäßig, oben heller (oder verschneit). */
const leafy = (q, x, y, z, base, top, v = 0, detail = 1) => {
  const g = new T.IcosahedronGeometry(q, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.12 * Math.sin(p.getX(i) * 0.3 + v) * Math.cos(p.getZ(i) * 0.27 + p.getY(i) * 0.2);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.92, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return [g.translate(x, y, z), (px, py, pz, ny) => mix(base, top, ny * 0.45 + 0.12)];
};

function tree(v, winter) {
  if (winter) { // kahl mit Schnee auf den Ästen
    const parts = [[tube(9, 5, 70, 0, -4, 0, 7), '#54413a']];
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + v;
      const l = 46 - i * 3;
      const put = (g) => g.rotateZ(-0.85).rotateY(a).translate(0, 40 + i * 8, 0);
      parts.push([put(tube(3.4, 1.4, l, 0, 0, 0, 5)), '#54413a'], [put(tube(3, 1.6, l * 0.85, 2, 6, 0, 5)), SNOW]);
    }
    return parts;
  }
  const base = ['hsl(128,26%,30%)', 'hsl(150,24%,29%)', 'hsl(96,24%,32%)'][v];
  const top = ['#86a76a', '#72a08a', '#a7a765'][v];
  return [[tube(9, 6, 52, 0, -4, 0, 7), '#5a4030'],
    ...[[0, 92, 0, 40], [-26, 74, 10, 27], [24, 78, -8, 29], [4, 72, 24, 26]].map(([x, y, z, q], i) => leafy(q, x, y, z, base, top, v + i))];
}

const bush = (v, winter) => [[0, 14, 0, 22], [-18, 10, 6, 15], [17, 11, 4, 17]].map(([x, y, z, q], i) => leafy(q, x, y, z, ['hsl(140,24%,24%)', 'hsl(108,22%,25%)'][v], winter ? SNOW : ['#74a07a', '#93a068'][v], i));

const boulder = (r, squash, v, winter, detail = 1) => {
  const g = new T.IcosahedronGeometry(r, detail + 1);
  const p = g.attributes.position;
  const f = 40 / r;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f];
    const k = 1 + 0.16 * Math.sin(x * 0.09 + v * 2) * Math.cos(z * 0.08 + v) + 0.09 * Math.sin(y * 0.2 + x * 0.12);
    p.setXYZ(i, (x * k * 1.15) / f, Math.max(-6, (y * k * squash) / f), (z * k) / f);
  }
  return [facet(g), (x, y, z, ny) => (ny > 0.62 ? (winter ? '#e9f0fd' : '#7f8a80') : ny > 0.45 ? (winter ? '#b2bfda' : '#757c8c') : '#5f647b')];
};
const rock = (v, winter) => [boulder(40, 0.78, v, winter)];
/** Bergmassiv für den Hintergrund: mehrere Zacken, oben Schnee. */
const mountain = (v, winter) => {
  const parts = [];
  for (const [x, z, r, h] of v ? [[0, 0, 190, 250], [150, 30, 130, 160], [-140, 40, 140, 185]] : [[-40, 0, 200, 215], [130, 10, 150, 270], [30, 90, 110, 110]]) {
    const g = new T.ConeGeometry(r, h, 9, 5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
      if (b > h / 2 - 1) continue;
      const k = 1 + 0.2 * Math.sin(a * 0.05 + b * 0.031 + v) * Math.cos(c * 0.047 + b * 0.02);
      p.setXYZ(i, a * k, b + 9 * Math.sin(a * 0.06 + c * 0.05), c * k);
    }
    const cap = h * (winter ? 0.42 : 0.72);
    parts.push([facet(g.translate(x, h / 2 - 8, z)), (px, py, pz, ny) => (py + 14 * Math.sin(px * 0.08 + pz * 0.06) > cap && ny > 0.1 ? '#c8d3ea' : ny > 0.5 ? '#66708a' : '#535c78')]);
  }
  return parts;
};

const flowers = (v) => {
  const r = seeded(v * 7 + 1);
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const a = r() * TAU;
    const q = r() * 26;
    const h = 10 + r() * 10;
    parts.push([tube(1.2, 1, h, Math.cos(a) * q, 0, Math.sin(a) * q, 3), '#42704a'], [ball(4.8, Math.cos(a) * q, h + 2, Math.sin(a) * q, 6, 4), BLOOMS[v][i % 2]]);
  }
  return parts;
};
const BLOOMS = [['#c9788f', '#d1b25a'], ['#8f7cc0', '#cfc6b4'], ['#c56f58', '#d0a878']];

/** Eingefasstes Blumenbeet, Pflanzen in Reihen; im Winter Schneewülste. */
const bed = (v, winter) => {
  const parts = [[box(150, 6, 62, 0, 0), winter ? '#8d9ac0' : '#3c2f2c']];
  for (const z of [-32, 32]) parts.push([box(158, 10, 6, 0, 0, z), WOOD]);
  for (const x of [-77, 77]) parts.push([box(6, 10, 62, x, 0, 0), WOOD]);
  if (winter) return [...parts, [blob(70, 13, 27, 0, 4, 0, 12, 5), SNOW]];
  for (let i = 0; i < 9; i++) {
    for (let k = 0; k < 3; k++) {
      const [x, z] = [-62 + i * 15.5, -19 + k * 19];
      const h = 9 + ((i * 7 + k * 5) % 4) * 2;
      parts.push([cone(6.5, h, x, 5, z, 5), '#41704e'], [ball(5.4, x, h + 6, z, 6, 4), BLOOMS[(v + k) % 3][(i + k) % 2]]);
    }
  }
  return parts;
};

const veggies = (v, winter) => {
  const parts = [[box(150, 5, 100), winter ? '#8d9ac0' : '#46362f']];
  for (let k = 0; k < 4; k++) {
    const z = -36 + k * 24;
    parts.push([box(144, 7, 11, 0, 2, z), winter ? SNOW : '#57433a']);
    for (let i = 0; i < 8; i++) {
      const x = -60 + i * 17;
      if (winter) { if ((i + k) % 3 === 0) parts.push([tube(1.5, 1, 16, x, 8, z, 4), '#5a4a40']); } else if (k % 2) parts.push([ball(7, x, 12, z, 7, 4), k === 1 ? '#7c9c5a' : '#8a5a86']);
      else parts.push([cone(6, 15, x, 8, z, 5), '#5b8a55']);
    }
  }
  return parts;
};

const fence = (v, winter) => {
  const c = winter ? '#7d6250' : '#b5aa98';
  const parts = [[box(90, 4, 3, 0, 14), c], [box(90, 4, 3, 0, 30), c]];
  for (let i = 0; i < 6; i++) parts.push([box(8, 38, 3, -37.5 + i * 15, 0, 2), c], [facet(new T.ConeGeometry(5.6, 7, 4).rotateY(Math.PI / 4)).translate(-37.5 + i * 15, 41, 2), winter ? SNOW : c]);
  return parts;
};
const hedge = (v, winter) => {
  const g = new T.BoxGeometry(92, 38, 30, 8, 3, 3).translate(0, 19, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    p.setXYZ(i, x, y + (y > 30 ? 2.5 * Math.sin(x * 0.4) : 0), z + 2.5 * Math.sin(x * 0.5 + y * 0.3) * Math.sign(z || 1));
  }
  g.computeVertexNormals();
  return [[facet(g), (x, y, z, ny) => (ny > 0.6 ? (winter ? SNOW : '#5f8a66') : mix('#2f4d3f', '#4a7355', (y / 40) * (0.6 + 0.4 * Math.sin(x * 0.9 + z)))) ]];
};
/** Koppelzaun aus Rundholz (Bergsee). */
const railing = (v, winter) => {
  const parts = [[new T.CylinderGeometry(2.8, 2.8, 104, 5).rotateZ(Math.PI / 2 + 0.03).translate(0, 30, 0), WOOD], [new T.CylinderGeometry(2.8, 2.8, 104, 5).rotateZ(Math.PI / 2 - 0.03).translate(0, 16, 0), WOOD], [tube(4.5, 4, 40, -46, -2, 0, 6), '#6d4a30']];
  if (winter) parts.push([box(92, 3, 5, 0, 32, 0), SNOW], [ball(5.5, -46, 38, 0, 6, 4), SNOW]);
  return parts;
};

/** Pavillon mit Lichtern unterm Dach. */
const pavilion = (v, winter) => {
  const parts = [[tube(88, 88, 10, 0, 0, 0, 8), '#8f8a92'], [tube(80, 80, 3, 0, 10, 0, 8), '#a07c5c'],
    [facet(new T.ConeGeometry(104, 62, 8).translate(0, 137, 0)), winter ? SNOW : '#54708a'], [facet(new T.CylinderGeometry(105, 105, 7, 8).translate(0, 104, 0)), '#d8d0c0'], [ball(8, 0, 172, 0, 8, 6), '#c9a24a'],
    [tube(20, 20, 26, 0, 13, 0, 10), '#7a5238'], [tube(30, 30, 4, 0, 39, 0, 12), '#b98a5c'], [tube(7, 9, 12, 0, 43, 0, 8), [6, 3.6, 1.4]]];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    const [x, z] = [Math.cos(a) * 80, Math.sin(a) * 80];
    parts.push([tube(4, 4, 92, x, 10, z, 6), '#d8d0c0']);
    if (i !== 1 && i !== 2) parts.push([box(58, 5, 3, 0, 36, 74).rotateY(Math.PI / 2 - a), '#d8d0c0'], [box(58, 3, 3, 0, 20, 74).rotateY(Math.PI / 2 - a), '#d8d0c0']);
  }
  return parts;
};
/** Gewächshaus, von innen beleuchtet. */
const greenhouse = (v, winter) => {
  const [w, d] = [170, 100];
  const glass = [0.95, 1.05, 0.62];
  const parts = [[box(w, 14, d), '#6d6a78'], [box(w - 4, 50, d - 4, 0, 14), (x, y, z) => mix([1.5, 1.15, 0.5], glass, y / 60)],
    ...gable(w - 6, d - 4, 64, 36, { wall: glass, tiles: winter ? '#c9d6ea' : [0.62, 0.8, 0.66], snow: false, eave: 5 })];
  for (let i = 0; i <= 6; i++) parts.push([box(3.5, 52, 2, -w / 2 + (i * w) / 6, 14, d / 2 - 1), '#e6e2d8']);
  for (const y of [38, 63]) parts.push([box(w, 3.5, 2.4, 0, y, d / 2 - 1), '#e6e2d8']);
  for (const x of [-60, -32, 32, 60]) parts.push([facet(new T.IcosahedronGeometry(12, 0).translate(x, 28, d / 2 - 3)), '#3f7a48']);
  parts.push([box(30, 46, 3, 0, 14, d / 2 + 0.5), '#7c6a54'], [box(20, 26, 2, 0, 30, d / 2 + 2), [2.4, 1.8, 0.8]]);
  if (winter) parts.push([box(w - 20, 6, 24, 0, 97, 0), SNOW]);
  return parts;
};
const shed = (v, winter) => {
  const wall = ['#7d5a48', '#5f6f7c'][v];
  const parts = [[box(120, 66, 84), wall], ...gable(120, 84, 66, 38, { wall, tiles: '#4c4450', snow: winter })];
  for (let i = 0; i < 7; i++) parts.push([box(2, 64, 2, -54 + i * 18, 0, 42), '#453430']);
  parts.push(...pane(-34, 28, 42, 26, 22), [box(32, 52, 3, 26, 0, 43), '#4a3528'], [ball(2.4, 36, 26, 46, 6, 4), '#c9a24a'],
    [box(5, 60, 4, 72, 0, 30).rotateX(-0.1), '#9a7a54'], [box(18, 14, 3, 72, 0, 30), '#8a8fa0']);
  return parts;
};
const igloo = () => {
  const dome = ball(66, 0, 0, 0, 16, 10);
  return [[facet(dome), (x, y, z) => (Math.abs(Math.sin(y * 0.24)) < 0.16 ? '#aebcdd' : '#dbe5f7')], [new T.CylinderGeometry(30, 30, 44, 12, 1, false).rotateX(Math.PI / 2).translate(0, 4, 66), '#dbe5f7'],
    [new T.CircleGeometry(21, 16).translate(0, 6, 88.6), [2.4, 1.3, 0.5]]];
};
/** Schneeballburg: Halbrund aus Blöcken mit Fähnchen und Munition. */
const snowfort = () => {
  const parts = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 9 - k; i++) {
    const a = (-0.12 + ((i + k * 0.5 + 0.5) / 9) * 1.24) * Math.PI;
    if (k === 2 && i % 2) continue;
    parts.push([box(25, 15, 15, 0, k * 15, 66).rotateY(a - Math.PI * 1.0), k % 2 ? '#d2def3' : '#dfe8f8']);
  }
  parts.push([tube(2, 2, 74, 0, 0, -58, 5), '#7a5238'], [box(36, 20, 1.6, 19, 52, -58), '#b5544c']);
  for (const [x, y, z] of [[-9, 6, 8], [9, 6, 8], [0, 6, -6], [0, 17, 3]]) parts.push([ball(9, x, y, z, 8, 6), SNOW]);
  return parts;
};
const snowman = (v) => [
  [ball(28, 0, 22, 0, 12, 8), SNOW], [ball(20, 0, 58, 0, 12, 8), SNOW], [ball(14, 0, 84, 0, 12, 8), SNOW],
  [new T.ConeGeometry(3, 16, 6).rotateX(Math.PI / 2).translate(0, 84, 20), '#d9803f'],
  [ball(2.2, -5, 89, 12, 5, 4), DARK], [ball(2.2, 5, 89, 12, 5, 4), DARK],
  ...(v ? [[cone(15, 26, 0, 93, 0, 10), '#a8504a'], [ball(5, 0, 120, 0, 6, 5), SNOW]] : [[tube(16, 16, 3, 0, 94, 0, 12), DARK], [tube(10, 10, 18, 0, 97, 0, 12), DARK]]),
  [new T.TorusGeometry(15, 4, 5, 12).rotateX(Math.PI / 2).translate(0, 71, 0), v ? '#4f7a94' : '#b5544c'],
  [tube(1.8, 1.4, 36, 0, 0, 0, 4).rotateZ(-1).translate(16, 60, 0), '#54413a'], [tube(1.8, 1.4, 36, 0, 0, 0, 4).rotateZ(1).translate(-16, 60, 0), '#54413a'],
];
const sled = () => {
  const parts = [];
  for (const z of [-13, 13]) parts.push([box(74, 4, 4, 0, 0, z), '#a8504a'], [box(4, 16, 4, 38, 0, z).rotateZ(0.4), '#a8504a'], [box(4, 12, 4, -24, 3, z), WOOD], [box(4, 12, 4, 18, 3, z), WOOD]);
  for (const z of [-12, -4, 4, 12]) parts.push([box(70, 3, 6.4, -2, 15, z), '#b98a5c']);
  return parts;
};
const bench = (v, winter) => {
  const parts = [];
  for (const x of [-36, 36]) parts.push([box(5, 22, 28, x, 0, 0), DARK], [box(5, 26, 4, x, 22, -13), DARK]);
  for (const z of [-10, 0, 10]) parts.push([box(92, 4, 8, 0, 22, z), PLANK]);
  for (const y of [32, 42]) parts.push([box(92, 7, 3, 0, y, -13), PLANK]);
  if (winter) parts.push([box(80, 6, 22, 0, 26, 0), SNOW], [box(88, 4, 6, 0, 49, -13), SNOW]);
  return parts;
};
/** Teich mit Seerosen und Enten; im Winter eine kleine Eisbahn mit Spuren. */
const pond = (v, winter) => {
  const parts = [[tube(112, 112, 3, 0, 0, 0, 26), winter ? '#7f98c0' : '#2f5b6c'], [tube(84, 84, 1, 0, 3, 0, 22), winter ? '#91aacd' : '#234a60']];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU;
    parts.push([facet(new T.IcosahedronGeometry(15 + (i % 3) * 3, 0)).scale(1.1, 0.6, 1).translate(Math.cos(a) * 113, 3, Math.sin(a) * 113), winter ? (i % 2 ? SNOW : '#aebbd8') : i % 3 ? '#6f7588' : '#868b98']);
  }
  if (winter) {
    for (let i = 0; i < 4; i++) parts.push([new T.RingGeometry(24 + i * 15, 25.6 + i * 15, 20, 1, i * 1.3, 3.6).rotateX(-Math.PI / 2).translate(i * 6 - 10, 4.4, i * 4 - 6), '#c4d3ea']);
    return parts;
  }
  for (const [x, z, q] of [[-50, 20, 13], [-34, 34, 10], [44, -30, 12], [58, -14, 9], [-20, -48, 11]]) parts.push([new T.CylinderGeometry(q, q, 1.6, 9, 1, false, 0.4, 5.4).translate(x, 5, z), '#4c7a55'], [ball(4, x, 8, z, 6, 4), '#c995a8']);
  for (const [x, z, a, c] of [[8, 14, 0.5, '#d8cfbf'], [34, 34, 2.4, '#8a6a4a'], [-6, -16, -0.6, '#8a6a4a']]) {
    const put = (g) => g.rotateY(a).translate(x, 4, z);
    parts.push([put(blob(14, 7, 8, 0, 4, 0, 8)), c], [put(ball(5.5, 11, 15, 0, 7, 5)), c === '#8a6a4a' ? '#3f6a55' : c], [put(box(6, 2, 4, 18, 13, 0)), '#cf9a48']);
  }
  return parts;
};
const barrow = (v, winter) => [[box(52, 20, 34, 0, 16), '#5f7f74'], [blob(24, 10, 15, 0, 34, 0), winter ? SNOW : '#54402f'], [new T.CylinderGeometry(11, 11, 5, 10).rotateX(Math.PI / 2).translate(36, 11, 0), DARK],
  ...[-13, 13].flatMap((z) => [[box(58, 4, 4, -40, 24, z), WOOD], [box(4, 18, 4, -20, 0, z), WOOD]])];
const hives = (v, winter) => [-46, 0, 46].flatMap((x, i) => [[box(34, 8, 30, x, 0), WOOD], ...[0, 1, 2].map((k) => [box(36, 17, 32, x, 8 + k * 18, 0), ['#c9b27c', '#8fa3a6', '#b98f72'][(i + k) % 3]]), [box(42, 5, 38, x, 62, 0), winter ? SNOW : '#6a6474'], [box(16, 4, 2, x, 12, 17), DARK]]);
const woodpile = (v, winter) => {
  const parts = [];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 7 - k; i++) parts.push([new T.CylinderGeometry(8.6, 8.6, 46, 7).rotateX(Math.PI / 2).translate((i - (6 - k) / 2) * 17.5, 8 + k * 15, 0), (x, y, z) => (Math.abs(z) > 22.5 ? '#b99468' : '#5d4434')]);
  if (winter) parts.push([box(70, 7, 44, 0, 60, 0), SNOW]);
  return parts;
};
const swing = (v, winter) => {
  const parts = [[new T.CylinderGeometry(4, 4, 150, 7).rotateZ(Math.PI / 2).translate(0, 104, 0), WOOD]];
  for (const x of [-68, 68]) for (const z of [-1, 1]) parts.push([tube(4.5, 4, 112, 0, 0, 0, 6).rotateX(-z * 0.3).translate(x, 0, z * 33), WOOD]);
  for (const x of [-28, 28]) parts.push([box(26, 3, 13, x, 30, 0), '#a8504a'], [box(1.6, 72, 1.6, x - 11, 32, 0), '#c9c2b4'], [box(1.6, 72, 1.6, x + 11, 32, 0), '#c9c2b4']);
  if (winter) parts.push([box(130, 4, 8, 0, 107, 0), SNOW]);
  return parts;
};
const birdhouse = (v, winter) => [[tube(3.5, 3, 62, 0, 0, 0, 6), WOOD], [box(30, 5, 30, 0, 62), PLANK], ...gable(28, 28, 80, 14, { wall: '#8c6a52', tiles: winter ? SNOW : '#a8504a', eave: 6 }), ...[-11, 11].flatMap((x) => [[box(3, 16, 3, x, 66, 11), WOOD], [box(3, 16, 3, x, 66, -11), WOOD]])];

// ---------- Bergsee ----------
/** Steg von (0, 0) nach vorn (+z), Länge 200. */
const jetty = (v, winter) => {
  const parts = [];
  for (let i = 0; i < 13; i++) parts.push([box(52, 4, 14, 0, 14, -92 + i * 15.4), i % 3 ? '#8a6446' : '#9b7352']);
  for (const x of [-24, 24]) for (const z of [-90, -30, 30, 90]) parts.push([tube(4.4, 4.4, 40, x, -8, z, 6), '#5b4232'], ...(winter ? [[ball(5.4, x, 32, z, 6, 4), SNOW]] : []));
  if (winter) parts.push([box(22, 3, 170, -10, 18, 0), SNOW]);
  return parts;
};
const boat = (v, winter) => {
  const hull = new T.CylinderGeometry(24, 13, 22, 14, 1, true).scale(2.3, 1, 1).translate(0, 11, 0);
  const parts = [[facet(hull), (x, y) => (y > 14 ? '#cfc7b6' : ['#7a4b43', '#456a7a', '#5d7258'][v])], [new T.CylinderGeometry(22, 22, 1, 14).scale(2.3, 1, 1).translate(0, winter ? 15 : 7, 0), winter ? SNOW : '#6d5040']];
  for (const x of [-20, 14]) parts.push([box(9, 3, 42, x, 16, 0), '#a5805c']);
  parts.push([box(76, 2.4, 3, 4, 21, 12).rotateY(0.12), '#b99468']);
  return parts;
};
const boathouse = (v, winter) => {
  const parts = [[box(136, 12, 150, 0, 4), '#6d5040'], [box(126, 60, 104, 0, 16, -20), '#7a4b43'], ...gable(126, 104, 76, 48, { wall: '#8b5a4e', tiles: '#454a5c', snow: winter, along: false }).map(([g, c]) => [g.translate(0, 0, -20), c])];
  for (const x of [-62, 62]) for (const z of [-66, 68]) parts.push([tube(5, 5, 34, x, -22, z, 6), '#4b382c']);
  parts.push([box(56, 48, 3, 0, 16, 33), '#33262a'], [box(50, 40, 3, 0, 18, 34), [1.7, 1.05, 0.45]], ...pane(-46, 34, 32, 18, 20), ...pane(46, 34, 32, 18, 20), [new T.TorusGeometry(10, 3, 6, 12).translate(0, 92, 33), '#d8d0c0']);
  return parts;
};
const hut = (v, winter) => {
  const parts = [];
  for (let k = 0; k < 6; k++) parts.push([new T.CylinderGeometry(7, 7, 138, 7).rotateZ(Math.PI / 2).translate(0, 7 + k * 12, 52), '#7a5840']);
  parts.push([box(130, 72, 104), '#6b4c38'], ...gable(130, 104, 72, 56, { wall: '#7a5840', tiles: '#4a3f42', snow: winter, eave: 18 }), ...pane(-36, 30, 59, 26, 24), [box(34, 54, 4, 26, 0, 59), '#493328'], [box(12, 14, 3, 26, 32, 61), LIT],
    [box(24, 44, 24, 38, 100, -16), '#7d7f8c'], [box(28, 5, 28, 38, 144, -16), winter ? SNOW : '#5f616e']);
  return parts;
};
const tent = (v) => [
  [facet(new T.CylinderGeometry(0.1, 58, 72, 4).rotateY(Math.PI / 4).scale(1.35, 1, 1).translate(0, 36, 0)), (x, y, z) => mix(['#9a6b45', '#5f7f86'][v], [1.8, 1.2, 0.5], z > 0 ? (1 - y / 74) * 0.55 : 0)],
  [facet(new T.ConeGeometry(20, 46, 3).scale(1, 1, 0.4).translate(0, 22, 35)), [3, 1.7, 0.6]], [tube(1.6, 1.6, 78, 0, 0, 0, 5), WOOD],
];
const campfire = () => {
  const parts = [];
  for (let i = 0; i < 9; i++) parts.push([facet(new T.IcosahedronGeometry(8, 0)).translate(Math.cos((i / 9) * TAU) * 27, 3, Math.sin((i / 9) * TAU) * 27), i % 2 ? STONE : '#686c80']);
  for (let i = 0; i < 5; i++) parts.push([tube(3.6, 2.6, 34, 0, 0, 0, 5).rotateZ(0.75).rotateY(i * 1.26).translate(Math.cos(i * 1.26) * 12, 2, -Math.sin(i * 1.26) * 12), '#4b352a']);
  parts.push([cone(11, 32, 0, 3, 0, 6), [5, 1.9, 0.4]], [cone(6, 21, 6, 3, 5, 5), [6, 3.6, 0.9]]);
  return parts;
};
const log = (v, winter) => [[new T.CylinderGeometry(11, 11, 84, 8).rotateZ(Math.PI / 2).translate(0, 11, 0), (x) => (Math.abs(x) > 41 ? '#b99468' : '#5d4434')], ...(winter ? [[box(74, 5, 14, 0, 19, 0), SNOW]] : [])];
const reeds = (v, winter) => {
  const r = seeded(v + 4);
  return Array.from({ length: 11 }, (_, i) => {
    const [x, z, h] = [(r() - 0.5) * 56, (r() - 0.5) * 24, 28 + r() * 26];
    return [[box(2, h, 2, x, 0, z), winter ? '#a39a86' : '#6f8a5c'], ...(i % 2 ? [[tube(2.6, 2.6, 11, x, h - 6, z, 5), '#6a4a34']] : [])];
  }).flat();
};
/** Eisloch mit Hocker, Angel und Eimer. */
const icehole = () => [[tube(25, 25, 2, 0, 0, 0, 16), '#dfe8f6'], [tube(17, 17, 1, 0, 2, 0, 14), '#1c3c58'], [box(22, 16, 20, 0, 0, -48), PLANK], [tube(9, 11, 16, 34, 0, -42, 10), '#6f7f94'], [box(2, 2, 62, 0, 18, -26).rotateX(0.1), WOOD]];
const bridge = (v, winter) => {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const x = -88 + i * 16;
    const up = 22 * (1 - (x / 96) ** 2);
    parts.push([box(14, 4, 62, x, 8 + up), i % 3 ? '#8a6446' : '#9b7352']);
    for (const z of [-30, 30]) if (i % 3 === 0 || i === 11) parts.push([box(5, 34, 5, x, 8 + up, z), '#6d5040']);
    for (const z of [-30, 30]) parts.push([box(17, 4, 5, x, 38 + up, z), winter ? SNOW : '#7d5a42']);
  }
  return parts;
};
const signpost = (v, winter) => [[tube(4, 4, 84, 0, 0, 0, 6), WOOD], [box(50, 13, 3, 16, 60, 4), PLANK], [box(44, 13, 3, -14, 42, 4), '#8f6844'], ...(winter ? [[box(50, 4, 6, 16, 73, 4), SNOW], [ball(6, 0, 84, 0, 6, 4), SNOW]] : [])];

export const NATURE = {
  fir: { rad: 58, h: 180, parts: fir, variants: 2, many: true },
  tree: { rad: 54, h: 130, parts: tree, variants: 3, many: true },
  bush: { rad: 32, h: 36, parts: bush, variants: 2 },
  rock: { rad: 46, h: 48, parts: rock, variants: 2 },
  mountain: { rad: 210, h: 280, parts: mountain, variants: 2, facing: true },
  flowers: { rad: 28, h: 26, parts: flowers, shadow: false, variants: 3 },
  bed: { rad: 80, h: 26, parts: bed, variants: 3, facing: true },
  veggies: { rad: 88, h: 26, parts: veggies, facing: true },
  fence: { rad: 45, h: 44, len: 90, parts: fence },
  hedge: { rad: 46, h: 40, len: 92, parts: hedge },
  railing: { rad: 48, h: 42, len: 92, parts: railing },
  pavilion: { rad: 106, h: 176, parts: pavilion, lights: () => [[0, 74, 30, '#ffb765', 0.9, 210]] },
  greenhouse: { rad: 104, h: 102, parts: greenhouse, facing: true, lights: () => [[0, 60, 74, '#e0d27a', 0.5, 190]] },
  shed: { rad: 82, h: 106, parts: shed, variants: 2, facing: true, lights: () => [[-34, 38, 52, '#ffb05a', 0.35, 110]] },
  igloo: { rad: 84, h: 66, parts: igloo, facing: true, lights: () => [[0, 14, 104, '#ffa24e', 0.4, 120]] },
  snowfort: { rad: 82, h: 74, parts: snowfort, facing: true },
  snowman: { rad: 30, h: 112, parts: snowman, variants: 2, facing: true },
  sled: { rad: 42, h: 20, parts: sled },
  parkbench: { rad: 48, h: 52, parts: bench, facing: true },
  pond: { rad: 126, h: 16, parts: pond, shadow: false },
  barrow: { rad: 48, h: 44, parts: barrow },
  hives: { rad: 70, h: 66, parts: hives, facing: true },
  woodpile: { rad: 62, h: 66, parts: woodpile, facing: true },
  swing: { rad: 80, h: 110, parts: swing, facing: true },
  birdhouse: { rad: 22, h: 100, parts: birdhouse, facing: true },
  jetty: { rad: 100, h: 34, parts: jetty },
  boat: { rad: 56, h: 24, parts: boat, variants: 3 },
  boathouse: { rad: 92, h: 128, parts: boathouse, facing: true, lights: () => [[0, 34, 52, '#ffab55', 0.6, 170]] },
  hut: { rad: 92, h: 148, parts: hut, facing: true, smoke: [[38, 150, -16]], lights: () => [[-20, 44, 72, '#ffab55', 0.5, 170]] },
  tent: { rad: 64, h: 78, parts: tent, variants: 2, facing: true, lights: () => [[0, 24, 48, '#ffb35c', 0.3, 110]] },
  campfire: { rad: 34, h: 40, parts: campfire, lights: () => [[0, 40, 0, '#ff8a3a', 1, 210]] },
  log: { rad: 42, h: 24, parts: log },
  reeds: { rad: 28, h: 50, parts: reeds, variants: 2, shadow: false },
  icehole: { rad: 40, h: 22, parts: icehole },
  bridge: { rad: 96, h: 66, parts: bridge },
  signpost: { rad: 26, h: 86, parts: signpost, facing: true },
};
