// Requisiten für Dorf und Stadt (Aufbau eines Eintrags: siehe props.js).
import * as T from '../../../vendor/three.module.min.js';
import { seeded } from '../render.js';
import { ball, blob, box, lathe, mix, tube } from './geometry.js';
import { DARK, LIT, SNOW, WOOD, cone, facet, gable, pane } from './props-nature.js';
import { TAU } from './shapes.js';

const STONE = '#858798';
const CREAM = '#cfc6b4';

/** Dorfhaus mit Fachwerk, Tür, Schornstein; drei Farben. */
function house(v, winter) {
  const [w, d, h, roof] = [[190, 140, 82, 74], [170, 130, 104, 66], [206, 140, 76, 82]][v];
  const wall = ['#dcae88', '#cdc2b4', '#b8928c'][v];
  const beam = '#533a30';
  const along = v !== 1;
  const parts = [[box(w, h, d), wall], ...gable(w, d, h, roof, { wall, tiles: ['#8a5048', '#665a78', '#80604a'][v], snow: winter, along, eave: 16 }), [box(w + 4, 12, d + 4), '#6f6b78']];
  const f = d / 2;
  for (const y of [h - 6, h * 0.46]) parts.push([box(w, 6, 3, 0, y, f), beam]);
  for (const x of [-w / 2 + 3, -w * 0.17, w * 0.17, w / 2 - 3]) parts.push([box(6, h, 3, x, 0, f), beam]);
  for (const side of [-1, 1]) parts.push([box(5, h * 0.5, 3, 0, 0, 0).rotateZ(side * 0.6).translate(side * w * 0.43, h * 0.5, f), beam]);
  parts.push(...pane(-w * 0.33, 24, f + 1, 26, 24), ...pane(w * 0.33, 24, f + 1, 26, 24, v !== 2), [box(30, 50, 4, 0, 0, f + 1), '#43302a'], [box(38, 5, 12, 0, 52, f + 4), winter ? SNOW : beam], [box(12, 12, 2, 0, 32, f + 3), LIT]);
  if (!along) parts.push(...pane(0, h + 12, f + 1, 22, 24), ...pane(-w * 0.33, 62, f + 1, 22, 22), ...pane(w * 0.33, 62, f + 1, 22, 22, false));
  for (const side of [-1, 1]) for (const z of [-32, 24]) parts.push([box(2, 28, 24, side * (w / 2 + 1), 26, z), z < 0 ? LIT : '#2b2f4c']);
  for (const x of [-w * 0.33, w * 0.33]) parts.push([box(34, 6, 8, x, 15, f + 5), '#6c4c3c'], [box(30, 5, 6, x, 20, f + 5), winter ? SNOW : ['#b56a72', '#c9a95c', '#8f7cc0'][v]]);
  parts.push([box(22, 58, 22, w * 0.26, h + 40, 20), '#8a6056'], [box(26, 6, 26, w * 0.26, h + 97, 20), winter ? SNOW : '#57403c']);
  return parts;
}

/** Dorfkirche: Schiff mit Rundbogenfenstern, Turm mit Uhr und Spitzhelm. */
function church(v, winter) {
  const wall = '#a9a2a4';
  const parts = [[box(190, 92, 110, 30), wall], ...gable(190, 110, 92, 74, { wall, tiles: '#54485a', snow: winter }).map(([g, c]) => [g.translate(30, 0, 0), c]), [box(200, 12, 118, 30), '#77737f']];
  for (const x of [-22, 24, 70, 112]) {
    parts.push([box(19, 38, 3, x, 28, 55), LIT], [new T.CircleGeometry(9.5, 10, 0, Math.PI).translate(x, 66, 56.6), LIT], [box(2.4, 47, 2, x, 28, 57), '#5a5462'], [box(19, 2.4, 2, x, 48, 57), '#5a5462']);
  }
  parts.push([box(74, 170, 74, -86, 0, 8), '#b3acad'], [box(82, 7, 82, -86, 168, 8), '#77737f'], [facet(new T.ConeGeometry(58, 104, 4).rotateY(Math.PI / 4).translate(-86, 226, 8)), winter ? (x, y) => (y < 250 ? SNOW : '#54485a') : '#54485a'],
    [new T.CircleGeometry(19, 20).translate(-86, 132, 46), '#e8dfc8'], [box(2.6, 14, 1, -86, 132, 47), DARK], [box(11, 2.6, 1, -81, 131, 47), DARK], [new T.TorusGeometry(19, 2, 5, 20).translate(-86, 132, 46), '#8a6f3c'],
    [box(30, 46, 3, -86, 0, 46), '#43302a'], [new T.CircleGeometry(15, 12, 0, Math.PI).translate(-86, 46, 47.6), LIT], [box(3, 24, 3, -86, 276, 8), '#c9a24a'], [box(14, 3, 3, -86, 288, 8), '#c9a24a']);
  for (const x of [-98, -74]) parts.push([box(11, 24, 3, x, 80, 45), '#2b2f4c']);
  return parts;
}

/** Marktstand mit gestreiftem Dach; Auslage je Fassung und Variante. */
function stall(v, winter) {
  const [a, b] = [['#a8504a', CREAM], ['#4f7a6c', CREAM], ['#a87f45', CREAM]][v];
  const parts = [[box(112, 34, 44, 0, 0, 6), '#76543f'], [box(118, 5, 52, 0, 34, 8), '#a5805c'], [box(108, 62, 3, 0, 34, -24), '#5f4436']];
  for (const x of [-56, 56]) for (const z of [-26, 32]) parts.push([box(5, z > 0 ? 82 : 98, 5, x, 0, z), WOOD]);
  for (let i = 0; i < 8; i++) parts.push([box(16.4, 4, 80, 0, 0, 0).rotateX(0.26).translate(-57.4 + i * 16.4, 90, 4), i % 2 ? b : a], [box(16.4, 11, 2.4, -57.4 + i * 16.4, 70, 43), i % 2 ? a : b]);
  if (winter) parts.push([box(112, 6, 46, 0, 0, 0).rotateX(0.26).translate(0, 96, -10), SNOW]);
  const goods = winter ? ['#c9a24a', '#a8504a', '#7a5238', '#4f7a94'] : ['#c07a45', '#7c9c5a', '#b5544c', '#c9a95c'];
  for (let i = 0; i < 9; i++) parts.push([v === 1 ? box(13, 11, 12, -44 + i * 11, 39, 8 + (i % 2) * 12) : ball(6.4, -44 + i * 11, 44, 8 + (i % 2) * 14, 7, 5), goods[(i + v) % 4]]);
  for (const x of [-34, 0, 34]) parts.push([ball(5, x, 76, 30, 7, 5), [6, 3.7, 1.4]]);
  return parts;
}

/** Großer Christbaum bzw. Maibaum mitten auf dem Platz. */
function festtree(v, winter) {
  const parts = [[tube(44, 40, 14, 0, 0, 0, 10), STONE], [tube(37, 37, 3, 0, 13, 0, 10), winter ? SNOW : '#4a7355']];
  if (!winter) {
    parts.push([tube(5.5, 3.6, 230, 0, 0, 0, 8), (x, y) => (Math.floor((y + x * 2) / 17) % 2 ? '#d8d2c4' : '#5f86a8')]);
    for (const [y, r] of [[150, 38], [186, 27]]) parts.push([new T.TorusGeometry(r, 4.6, 6, 20).rotateX(Math.PI / 2).translate(0, y, 0), (x, py, z) => (Math.sin(Math.atan2(z, x) * 7) > 0 ? '#5f8a66' : '#b5544c')], ...[0, 1, 2].map((k) => [box(r * 2, 1.4, 1.4, 0, y, 0).rotateY((k * Math.PI) / 3), WOOD]));
    parts.push([facet(new T.ConeGeometry(19, 44, 8).translate(0, 244, 0)), '#4f7a58']);
    return parts;
  }
  for (let i = 0; i < 5; i++) {
    const q = 66 - i * 12;
    parts.push([facet(new T.ConeGeometry(q, 62, 12).translate(0, 50 + i * 34, 0)), (x, y, z) => mix('#234b41', SNOW, Math.hypot(x, z) / q < 0.75 ? 0.3 : 0.05)]);
    for (let k = 0; k < 7 - i; k++) {
      const a = (k / (7 - i)) * TAU + i * 0.7;
      parts.push([ball(4.4, Math.cos(a) * q * 0.9, 25 + i * 34, Math.sin(a) * q * 0.9, 6, 5), [[5, 3, 1.1], '#b5544c', '#c9a24a'][k % 3]]);
    }
  }
  parts.push([ball(9, 0, 222, 0, 8, 6), [6, 4, 1.4]]);
  return parts;
}

const fountain = (v, winter) => {
  const water = winter ? '#a9c0de' : '#43788c';
  const parts = [[lathe([[78, 0], [80, 22], [70, 22], [70, 8], [0, 8]], 20), STONE], [tube(69, 69, 1, 0, 15, 0, 20), water], [tube(9, 7, 54, 0, 8, 0, 8), '#9a9cab'], [lathe([[7, 48], [34, 58], [36, 62], [30, 62], [0, 58]], 16), '#9a9cab'], [tube(30, 30, 1, 0, 59, 0, 14), water], [ball(8, 0, 72, 0, 8, 6), '#9a9cab']];
  if (winter) {
    parts.push([new T.TorusGeometry(75, 5, 5, 20).rotateX(Math.PI / 2).translate(0, 23, 0), SNOW], [blob(10, 5, 10, 0, 78, 0, 8, 5), SNOW]);
    for (let i = 0; i < 10; i++) parts.push([new T.ConeGeometry(3, 22, 5).rotateX(Math.PI).translate(Math.cos(i * 0.628) * 33, 48, Math.sin(i * 0.628) * 33), '#c4d8ee']);
  } else for (let i = 0; i < 10; i++) parts.push([box(2.4, 44, 2.4, Math.cos(i * 0.628) * 36, 16, Math.sin(i * 0.628) * 36), '#8fb6c4']);
  return parts;
};

const well = (v, winter) => {
  const parts = [[lathe([[40, 0], [40, 34], [31, 34], [31, 8], [0, 8]], 16), (x, y, z) => (Math.sin(Math.atan2(z, x) * 11 + Math.floor(y / 12) * 2) > 0 ? '#8d8e9e' : '#74768a')], [tube(31, 31, 1, 0, 14, 0, 14), '#1d3348'], [new T.CylinderGeometry(4, 4, 74, 7).rotateZ(Math.PI / 2).translate(0, 72, 0), WOOD], [box(1.6, 34, 1.6, 0, 38), CREAM], [tube(8, 10, 13, 0, 32, 0, 9), '#8a6446']];
  for (const x of [-36, 36]) parts.push([box(7, 84, 7, x, 0), WOOD]);
  return [...parts, ...gable(92, 62, 84, 30, { wall: '#6d4a3a', tiles: '#6c4836', snow: winter, eave: 7 })];
};

/** Karussell; der drehende Teil ist ein eigenes Stück (carouselRide). */
const carousel = (v, winter) => [[tube(96, 96, 12, 0, 0, 0, 20), '#7c4a4c'], [tube(90, 90, 3, 0, 12, 0, 20), '#a5805c'], [tube(15, 15, 96, 0, 12, 0, 10), CREAM],
  [facet(new T.ConeGeometry(108, 50, 16).translate(0, 135, 0)), winter ? (x, y, z) => (Math.hypot(x, z) < 96 ? SNOW : '#a8504a') : (x, y, z) => (Math.floor(((Math.atan2(z, x) + 7) * 8) / Math.PI) % 2 ? '#a8504a' : CREAM)],
  [new T.CylinderGeometry(108, 108, 13, 16, 1, true).translate(0, 105, 0), '#c9a24a'], ...Array.from({ length: 16 }, (_, i) => [ball(4, Math.cos((i / 16) * TAU) * 109, 99, Math.sin((i / 16) * TAU) * 109, 6, 4), [6, 3.7, 1.4]]), [ball(8, 0, 164, 0, 8, 6), '#c9a24a']];
const carouselRide = () => Array.from({ length: 6 }, (_, i) => {
  const put = (g) => g.translate(66, 0, 0).rotateY((i / 6) * TAU);
  const up = (i % 2) * 11;
  const c = [CREAM, '#7a5a4a', '#6c7f94'][i % 3];
  return [[put(tube(1.7, 1.7, 88, 0, 14, 0, 5)), '#c9a24a'], [put(blob(9, 10, 20, 0, 44 + up, 0, 8)), c], [put(box(7, 22, 9, 0, 46 + up, -16).rotateX(0.06)), c], [put(box(7, 8, 16, 0, 64 + up, -22)), c], [put(box(14, 6, 14, 0, 51 + up, 2)), '#a8504a'],
    ...[-1, 1].flatMap((x) => [-12, 12].map((z) => [put(box(3.6, 22, 3.6, x * 5, 18 + up, z)), c]))];
}).flat();

/** Baum im Kübel bzw. Beet auf dem Platz. */
const planter = (v, winter) => [[box(52, 22, 52), v ? '#76687a' : '#7c5a46'], [box(46, 2, 46, 0, 21), winter ? SNOW : '#46362f'], [tube(4, 3.4, 40, 0, 20, 0, 6), '#5a4030'],
  ...(v ? [44, 66, 86].map((y, i) => [facet(new T.ConeGeometry(30 - i * 7, 34, 9).translate(0, y + 10, 0)), winter ? (x, py, z) => mix('#2b5247', SNOW, Math.hypot(x, z) < 17 ? 0.6 : 0.2) : '#3f6a52']) : [[facet(new T.IcosahedronGeometry(29, 1)).translate(0, 76, 0), (x, y) => mix('#35594a', winter ? SNOW : '#7c9f74', (y - 66) / 34)]])];

const barrels = (v, winter) => [[-22, 0], [22, 4], [0, -26]].flatMap(([x, z]) => [[lathe([[14, 0], [18, 16], [18, 26], [14, 42], [0, 42]], 10).translate(x, 0, z), '#7a5238'], [tube(18.6, 18.6, 4, x, 12, z, 10), DARK], [tube(18.6, 18.6, 4, x, 27, z, 10), DARK], ...(winter ? [[tube(13, 11, 5, x, 42, z, 8), SNOW]] : [])]);
const cart = (v, winter) => [[box(92, 22, 50, 0, 20), '#8a5f3c'], [blob(42, 15, 22, 0, 40, 0), winter ? SNOW : '#b59a5a'], ...[-28, 26].flatMap((x) => [-28, 28].map((z) => [new T.TorusGeometry(15, 3, 5, 12).translate(x, 16, z), DARK])), ...[-12, 12].map((z) => [box(50, 4, 4, 68, 18, z), WOOD])];

// ---------- Stadt ----------
const FRONTS = [['#6f74a6', '#969ac4'], ['#947a9c', '#b89cba'], ['#64899f', '#8db0c2'], ['#a08880', '#c4aba0']];
/** Stadthaus: Sockel mit Laden, Fensterraster, Dachaufbauten. */
function tower(v, winter) {
  const r = seeded(v * 17 + 5);
  const [w, d, h] = [[126, 100, 196], [156, 100, 150], [108, 96, 236], [172, 100, 176]][v];
  const [wall, trim] = FRONTS[v];
  const f = d / 2;
  const parts = [[box(w, h, d), wall], [box(w + 8, 7, d + 8, 0, h), trim], [box(w - 8, 1, d - 8, 0, h + 6.6), winter ? '#d5def2' : '#3d4060'], [box(w + 3, 5, d + 3, 0, 44), trim]];
  const cols = Math.floor((w - 12) / 25);
  const quad = (x, y, qw, qh, c) => parts.push([new T.PlaneGeometry(qw, qh).translate(x, y, f + 1), c]);
  const warm = [[4, 2.5, 1.05], [3.2, 2.5, 1.5], [1.5, 1.9, 2.6]];
  for (let k = 0; k * 28 + 72 < h - 6; k++) {
    for (let i = 0; i < cols; i++) quad((i - (cols - 1) / 2) * 25, 68 + k * 28, 14, 18, r() < 0.5 ? warm[Math.floor(r() * 2.4)] : '#262a4a');
    if (v === 1) parts.push([box(w - 6, 2.5, 8, 0, 55 + k * 28, f + 3), trim]);
  }
  for (const side of [-1, 1]) for (let k = 0; k * 28 + 72 < h - 6; k++) for (const z of [-24, 4, 30]) parts.push([new T.PlaneGeometry(14, 18).rotateY((side * Math.PI) / 2).translate(side * (w / 2 + 1), 68 + k * 28, z), r() < 0.35 ? warm[0] : '#262a4a']);
  // Laden im Erdgeschoss mit Markise und Leuchtschrift
  const neon = [[0.5, 2.6, 2.9], [3.6, 0.9, 1.7], [3.2, 2.0, 0.6], [1.2, 2.9, 1.5]][v];
  quad(-w * 0.12, 20, w * 0.6, 28, [2.6, 1.8, 0.95]);
  quad(w * 0.34, 18, 20, 36, '#2b2438');
  const n = Math.round((w * 0.62) / 13);
  for (let i = 0; i < n; i++) parts.push([box(13, 3, 20, 0, 0, 0).rotateX(0.5).translate(-w * 0.12 + (i - (n - 1) / 2) * 13, 39, f + 9), i % 2 ? CREAM : ['#a8504a', '#4f7a6c', '#4d6a94', '#a87f45'][v]]);
  for (let i = 0; i < 5; i++) if (i !== v) parts.push([box(9, 9, 2, -w * 0.12 + (i - 2) * 14, 47, f + 3), neon]);
  if (v === 2) {
    parts.push([tube(20, 20, 26, 18, h + 20, -8, 10), '#76584a'], [cone(23, 14, 18, h + 46, -8, 10), winter ? SNOW : '#54404a']);
    for (const [x, z] of [[4, -20], [32, -20], [4, 6], [32, 6]]) parts.push([box(3, 16, 3, x, h + 6, z), DARK]);
  } else if (v === 0) parts.push([box(34, 20, 30, 24, h + 6, -10), trim], [tube(1.6, 1.2, 46, -30, h + 6, -8, 5), DARK], [ball(3, -30, h + 53, -8, 6, 4), [5, 0.6, 0.5]]);
  else parts.push([box(26, 14, 24, -34, h + 6, -12), trim], [box(26, 14, 24, 14, h + 6, -12), trim], [box(40, 24, 3, w * 0.18, h + 14, 22), neon], [box(3, 12, 3, w * 0.18, h + 6, 20), DARK]);
  return parts;
}

/** Uhrturm in der Häuserzeile. */
const clocktower = (v, winter) => {
  const parts = [[box(100, 210, 90), '#7a6f82'], [box(110, 9, 100, 0, 206), '#a396a6'], [box(104, 12, 94), '#a396a6'], [facet(new T.ConeGeometry(76, 72, 4).rotateY(Math.PI / 4).translate(0, 251, 0)), winter ? SNOW : '#4a5c74'], [tube(2, 1, 30, 0, 284, 0, 5), '#c9a24a'],
    [new T.CircleGeometry(35, 26).translate(0, 160, 46), [1.9, 1.7, 1.25]], [new T.TorusGeometry(35, 3.4, 5, 26).translate(0, 160, 46), '#8a6f3c'], [box(34, 60, 3, 0, 0, 45), '#33262a'], [box(24, 52, 2, 0, 0, 47), [2.2, 1.4, 0.6]]];
  for (let i = 0; i < 12; i++) parts.push([box(3, 7, 1, 0, 25, 0).rotateZ((i / 12) * TAU).translate(0, 160, 47), DARK]);
  const [h, m] = winter ? [0.05, TAU / 12] : [-TAU / 6, TAU / 6]; // fünf vor zwölf bzw. zehn nach zehn
  parts.push([box(4.4, 17, 1.4).rotateZ(h).translate(0, 160, 48), DARK], [box(3, 27, 1.4).rotateZ(m).translate(0, 160, 48.5), DARK]);
  for (const y of [78, 104]) for (const x of [-30, 0, 30]) parts.push([box(12, 17, 2, x, y, 45), (x + y) % 4 ? '#262a4a' : [4, 2.5, 1.05]]);
  return parts;
};
/** Normaluhr: beleuchtete Standuhr am Straßenrand. */
const streetclock = (v, winter) => {
  const parts = [[tube(9, 6, 10, 0, 0, 0, 8), DARK], [tube(3.6, 3.6, 78, 0, 8, 0, 8), DARK], [new T.CylinderGeometry(25, 25, 13, 22).rotateX(Math.PI / 2).translate(0, 106, 0), '#4a4e6a'], [new T.CircleGeometry(22, 22).translate(0, 106, 7.2), [1.9, 1.75, 1.35]], [box(16, 4, 14, 0, 130), winter ? SNOW : '#4a4e6a']];
  for (let i = 0; i < 12; i++) parts.push([box(2.4, 5, 1, 0, 15, 0).rotateZ((i / 12) * TAU).translate(0, 106, 7.8), DARK]);
  const [h, m] = winter ? [0.05, TAU / 12] : [-TAU / 6, TAU / 6]; // fünf vor zwölf bzw. zehn nach zehn
  parts.push([box(3.4, 11, 1).rotateZ(h).translate(0, 106, 8.4), DARK], [box(2.4, 17, 1).rotateZ(m).translate(0, 106, 8.8), '#a8504a']);
  return parts;
};
/** Leuchtreklame auf Stelzen: Sektflasche und Gläser (Saison), Rakete bzw. Ball sonst. */
const billboard = (v, winter) => {
  const parts = [[box(150, 84, 6, 0, 62), '#2f3154'], [box(158, 5, 9, 0, 146), '#8d90a8'], [box(158, 5, 9, 0, 58), '#8d90a8'], ...[-50, 50].map((x) => [box(7, 62, 7, x, 0), '#5c6078'])];
  const at = (g, c) => parts.push([g.translate(0, 0, 4), c]);
  const [gold, pink, teal, white] = [[3.4, 2.2, 0.7], [3.2, 0.8, 1.3], [0.5, 2.2, 2.5], [2.6, 2.5, 2.2]];
  if (v) {
    at(cone(12, 22, 0, 0, 0, 3).scale(1, 1, 0.1).translate(-34, 112, 0), pink);
    at(box(17, 34, 1, -34, 78), white);
    at(box(8, 16, 1, -47, 74), pink);
    at(box(8, 16, 1, -21, 74), pink);
    at(cone(7, 14, 0, 0, 0, 3).rotateX(Math.PI).scale(1, 1, 0.1).translate(-34, 77, 0), gold);
  } else {
    at(box(17, 40, 1, -38, 72), winter ? [0.7, 2.2, 1.1] : teal);
    at(box(7, 22, 1, -38, 112), gold);
    at(box(17, 12, 1.6, -38, 84), white);
  }
  for (const [y, w, c] of [[120, 62, white], [102, 48, teal], [84, 56, gold]]) at(box(w, 7, 1, 28 - (62 - w) / 2, y), c);
  for (let i = 0; i < 9; i++) for (const y of [68, 140]) at(ball(2, -66 + i * 16.5, y, 0, 5, 4), [4, 2.8, 1.2]);
  if (winter) parts.push([box(150, 6, 11, 0, 150), SNOW]);
  return parts;
};
const CARS = ['#a04a48', '#4b7896', '#b59550', '#7d8296'];
const car = (v, winter) => {
  const parts = [[box(88, 15, 40, 0, 7), CARS[v]], [box(48, 14, 34, -5, 22), '#3a4766'], [box(42, 3, 31, -5, 36), winter ? SNOW : CARS[v]], [box(90, 5, 42, 0, 5), DARK]];
  for (const x of [-27, 27]) for (const z of [-19, 19]) parts.push([new T.CylinderGeometry(8, 8, 5, 10).rotateX(Math.PI / 2).translate(x, 8, z), '#191a28']);
  for (const z of [-13, 13]) parts.push([box(2, 5, 8, 44, 13, z), [4, 3.4, 2]], [box(2, 5, 8, -44, 13, z), [3, 0.4, 0.3]]);
  if (winter) parts.push([box(24, 3, 30, 31, 22), SNOW]);
  return parts;
};
/** Haltestelle: Glashäuschen mit Bank und Schild. */
const tramstop = (v, winter) => [[box(150, 6, 52), '#8d90a8'], [box(140, 5, 48, 0, 86, -2), winter ? SNOW : '#4d6a7c'], [box(144, 4, 52, 0, 82, -2), '#5c6078'], [box(132, 60, 2, 0, 16, -22), '#5f86a0'], ...[-66, 66].flatMap((x) => [[box(4, 78, 4, x, 6, -22), '#5c6078'], [box(4, 78, 4, x, 6, 18), '#5c6078']]),
  [box(84, 4, 16, -12, 24, -12), WOOD], [box(4, 20, 14, -46, 6, -12), DARK], [box(4, 20, 14, 22, 6, -12), DARK], [box(24, 40, 3, 52, 26, -19), [1.6, 1.9, 2.4]], [box(120, 2, 5, 0, 80, 4), [3.4, 3.1, 2.4]],
  [tube(2.6, 2.6, 104, 88, 0, 16, 6), '#5c6078'], [new T.CylinderGeometry(15, 15, 3, 16).rotateX(Math.PI / 2).translate(88, 108, 16), '#c9a24a'], [box(4, 15, 1, 88, 101, 18.4), '#3f6a52'], [box(13, 4, 1, 88, 112, 18.4), '#3f6a52']];
const trafficlight = () => [[tube(3, 3, 78, 0, 0, 0, 6), '#4a4e6a'], [box(13, 34, 10, 0, 70), DARK], [ball(4.4, 0, 96, 5, 7, 5), [3.4, 0.4, 0.3]], [ball(4.4, 0, 86, 5, 7, 5), '#4a3f20'], [ball(4.4, 0, 76, 5, 7, 5), '#1f4a34']];
/** Straßencafé: Sonnenschirm mit Tisch; im Winter Heizpilz und Decken. */
const cafe = (v, winter) => {
  const parts = [[tube(3, 3, 92, 0, 0, 0, 6), CREAM], [facet(new T.ConeGeometry(56, 24, 8).translate(0, 92, 0)), (x, y, z) => (winter && Math.hypot(x, z) < 30 ? SNOW : Math.floor(((Math.atan2(z, x) + 7) * 4) / Math.PI) % 2 ? CREAM : ['#a8504a', '#4d6a94'][v])], [tube(24, 24, 3, 0, 32, 0, 12), CREAM], [tube(4, 4, 7, 10, 35, 6, 7), [5, 3, 1.2]]];
  for (const a of [0.5, 2.6, 4.7]) parts.push(...[[box(18, 3, 18, 38, 18), WOOD], [box(3, 22, 18, 47, 18), WOOD], [box(3, 18, 3, 31, 0, 7), DARK], [box(3, 18, 3, 45, 0, -7), DARK]].map(([g, c]) => [g.rotateY(a), c]));
  return parts;
};
const kiosk = (v, winter) => [[tube(42, 42, 76, 0, 0, 0, 8), '#4d6a6c'], [tube(43, 43, 7, 0, 0, 0, 8), '#35495a'], [facet(new T.ConeGeometry(58, 30, 8).translate(0, 91, 0)), winter ? SNOW : '#5c7f7a'], [box(44, 28, 4, 0, 34, 39), [2.6, 1.8, 0.95]], [box(52, 4, 14, 0, 30, 42), CREAM], [box(50, 10, 4, 0, 65, 40), [3.2, 2.0, 0.6]], [ball(6, 0, 110, 0, 7, 5), '#c9a24a']];
const hydrant = () => [[tube(7, 6, 22, 0, 0, 0, 8), '#a8504a'], [ball(7, 0, 23, 0, 8, 5), '#a8504a'], [box(21, 6, 6, 0, 12), '#a8504a']];

export const TOWN = {
  house: { rad: 112, h: 190, parts: house, facing: true, variants: 3, many: true, smoke: [[50, 168, 24]], lights: () => [[0, 34, 92, '#ffac58', 0.35, 0]] },
  church: { rad: 142, h: 270, parts: church, facing: true, lights: () => [[50, 50, 84, '#ffac58', 0.7, 0], [-86, 40, 70, '#ffac58', 0.35, 120]] },
  stall: { rad: 68, h: 102, parts: stall, facing: true, variants: 3, lights: () => [[0, 70, 40, '#ffb765', 0.5, 150]] },
  festtree: { rad: 68, h: 240, parts: festtree, lights: (v, winter) => (winter ? [[0, 70, 60, '#ffb765', 0.7, 190], [0, 222, 0, '#ffd98a', 0, 130]] : []) },
  fountain: { rad: 84, h: 76, parts: fountain },
  well: { rad: 56, h: 116, parts: well, facing: true },
  carousel: { rad: 112, h: 165, parts: carousel, lights: () => [[0, 92, 60, '#ffb765', 0.9, 230]] },
  carouselRide: { rad: 0, h: 0, parts: carouselRide },
  planter: { rad: 38, h: 100, parts: planter, facing: true, variants: 2 },
  barrels: { rad: 44, h: 46, parts: barrels },
  cart: { rad: 64, h: 54, parts: cart },
  tower: { rad: 92, h: 236, parts: tower, facing: true, variants: 4, many: true, lights: (v) => [[0, 30, 84, ['#ffc98a', '#ff9fb4', '#ffd08a', '#a8f0c4'][v], 0.4, 0]] },
  clocktower: { rad: 76, h: 280, parts: clocktower, facing: true, lights: () => [[0, 160, 60, '#ffe0a8', 0, 200], [0, 34, 70, '#ffc98a', 0.35, 0]] },
  streetclock: { rad: 26, h: 132, parts: streetclock, facing: true, lights: () => [[0, 106, 22, '#ffe6b8', 0.5, 150]] },
  billboard: { rad: 82, h: 152, parts: billboard, facing: true, variants: 2, lights: () => [[0, 100, 40, '#ffb0c0', 0.5, 230]] },
  car: { rad: 48, h: 40, parts: car, variants: 4 },
  tramstop: { rad: 88, h: 100, parts: tramstop, facing: true, lights: () => [[0, 74, 10, '#dfe6ff', 0.6, 170]] },
  trafficlight: { rad: 12, h: 104, parts: trafficlight, facing: true, shadow: false },
  cafe: { rad: 60, h: 106, parts: cafe, variants: 2, lights: () => [[10, 46, 6, '#ffb765', 0.35, 90]] },
  kiosk: { rad: 56, h: 110, parts: kiosk, facing: true, lights: () => [[0, 50, 60, '#ffc98a', 0.5, 150]] },
  hydrant: { rad: 12, h: 30, parts: hydrant },
};
