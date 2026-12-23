// Requisiten für Keller und Halle (Aufbau eines Eintrags: siehe props.js).
import * as T from '../../../vendor/three.module.min.js';
import { ball, blob, box, lathe, mix, tube } from './geometry.js';
import { lacquered, paintedWood } from './materials.js';
import { barrelParts } from './obstacles.js';
import { DARK, cone, facet } from './props-nature.js';
import { TAU } from './shapes.js';

const FLAME = [8, 5, 1.8];
const GLASS = ['#3f6b52', '#6d3a44', '#86704a'];
const IRON = '#5c6078';

/** Flasche, stehend; tilt/turn legen sie ins Regal. */
const bottle = (x, y, z, color, cap, h = 1) => [[lathe([[0, 0], [9, 0], [9.5, 32 * h], [3.8, 45 * h], [3.4, 58 * h], [0, 58 * h]], 7).translate(x, y, z), color, 0.6], [tube(4.4, 4.4, 12, x, y + 47 * h, z, 6), cap, 0.7]];
/** Liegender Flaschenboden im Regal. */
const butt = (x, y, z, color) => [new T.CylinderGeometry(8, 8, 20, 7).rotateX(Math.PI / 2).translate(x, y, z), color];

const bricks = (a, b) => (x, y, z, ny) => {
  if (Math.abs(ny) > 0.8) return '#33262a';
  const row = Math.floor(y / 15);
  return mix(a, b, 0.5 + 0.5 * Math.sin(Math.floor((x + row * 13) / 27) * 2.3 + row * 1.9));
};
/** Kellerwand mit Gewölbenische (Breite 280, steht vorn auf z = 0, dahinter massiv). */
function vault(v, winter) {
  const [W, H, R, D] = [280, 236, 92, 56];
  const wall = new T.Shape();
  wall.moveTo(-W / 2, 0);
  wall.lineTo(-R, 0);
  wall.lineTo(-R, 78);
  wall.absarc(0, 78, R, Math.PI, 0, true);
  wall.lineTo(R, 0);
  wall.lineTo(W / 2, 0);
  wall.lineTo(W / 2, H);
  wall.lineTo(-W / 2, H);
  const parts = [[new T.ExtrudeGeometry(wall, { depth: D, bevelEnabled: false, curveSegments: 9 }).translate(0, 0, -D), '#5e4840'], [box(R * 2, H, 4, 0, 0, -D - 2), '#38292a'], [box(W, 3, 420, 0, H, -210), '#2a1f22'], [box(W, 14, 6, 0, 0, 2), '#453531']];
  // Bogensteine
  for (let i = 0; i < 11; i++) {
    const a = ((i + 0.5) / 11) * Math.PI;
    parts.push([box(24, 20, 6, 0, R - 2, 0).rotateZ(a - Math.PI / 2).translate(0, 78, 1), i % 2 ? '#8a6c5a' : '#7a5e50']);
  }
  for (const x of [-R - 9, R + 9]) for (let k = 0; k < 4; k++) parts.push([box(20 + (k % 2) * 7, 18, 6, x, k * 19.5, 1), k % 2 ? '#7a5e50' : '#8a6c5a']);
  // einzelne vorstehende Ziegel, damit die Wand lebt
  for (let i = 0; i < 26; i++) {
    const [x, y] = [-134 + ((i * 97) % 268), 10 + ((i * 53) % 15) * 15];
    if (Math.abs(x) < R + 26 && y < 78 + R + 26) continue;
    parts.push([box(25, 12, 3, x, y, 0.5), bricks('#7a5e50', '#54403a')(x, y, 0, 0)]);
  }
  for (const side of [-1, 1]) parts.push([box(8, 4, 16, side * 122, 112, 8), IRON], [tube(6, 5, 18, side * 122, 116, 14, 8), '#d8c9a8'], [lathe([[0, 134], [3.4, 139], [2.4, 146], [0, 154]], 7).translate(side * 122, 0, 14), FLAME]);
  if (v === 0) { // liegende Fässer, gestapelt
    for (const [x, y] of [[-46, 34], [46, 34], [0, 110]]) parts.push(...keg(x, y, -24, 40, 60));
  } else if (v === 1) { // Flaschenregal
    for (let k = 0; k < 5; k++) {
      parts.push([box(R * 2 - 8, 5, 40, 0, 14 + k * 26, -26), '#6b4b36']);
      const half = Math.min(R - 12, Math.sqrt(Math.max(0, R * R - Math.max(0, 30 + k * 26 - 78) ** 2)) - 12);
      for (let i = 0; i * 19 < half * 2; i++) parts.push(butt(-half + 6 + i * 19, 28 + k * 26, -16, GLASS[(i + k * 2) % 3]));
    }
  } else { // Riesenfass mit Zapfhahn
    parts.push(...keg(0, 84, -18, 80, 66), [box(150, 14, 40, 0, 0, -18), '#54392c'], [box(8, 10, 16, 0, 26, 20), '#c9a24a'], [box(4, 12, 4, 0, 36, 24), '#c9a24a'],
      [box(60, 18, 3, 0, 76, 18), '#c0a878'], [box(44, 3, 1, 0, 86, 20), '#6b4b36'], [box(34, 3, 1, 0, 80, 20), '#6b4b36']);
  }
  if (winter) for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI;
    parts.push([ball(4, Math.cos(a) * (R + 12), 78 + Math.sin(a) * (R + 12), 8, 6, 4), i % 3 ? [2.6, 1.9, 0.8] : '#a8504a']);
  }
  return parts;
}
/** Liegendes Fass, Boden nach vorn. */
function keg(x, y, z, r, l) {
  const body = lathe([[r * 0.84, 0], [r, l * 0.5], [r * 0.84, l]], 14).rotateX(Math.PI / 2).translate(x, y, z - l / 2);
  return [[body, '#8a5c3c'], [new T.CircleGeometry(r * 0.8, 14).translate(x, y, z + l / 2 - 1.5), (px) => (Math.floor((px - x + 200) / (r * 0.3)) % 2 ? '#a87650' : '#b58460')],
    ...[0.12, 0.88].map((k) => [new T.CylinderGeometry(r * 0.9 + 1, r * 0.9 + 1, l * 0.1, 14, 1, true).rotateX(Math.PI / 2).translate(x, y, z - l / 2 + l * k), IRON])];
}
/** Fasslager: drei unten, zwei oben, auf Balken. */
const kegs = (v) => {
  const parts = [[box(200, 9, 10, 0, 0, -20), '#54392c'], [box(200, 9, 10, 0, 0, 20), '#54392c']];
  for (const x of [-64, 0, 64]) parts.push(...keg(x, 39, 0, 31, 74));
  for (const x of v ? [-32] : [-32, 32]) parts.push(...keg(x, 92, 0, 31, 74));
  return parts;
};
/** Rüttelpult: zwei gelochte Bretter als Giebel, Flaschenhälse stecken darin. */
const riddling = (v, winter) => {
  const parts = [];
  for (const side of [1, -1]) {
    const put = (g) => g.rotateX(-side * 0.42).translate(0, 0, side * 34);
    parts.push([put(box(120, 88, 5)), '#8a6446']);
    if (side < 0) continue;
    for (let k = 0; k < 4; k++) for (let i = 0; i < 6; i++) {
      parts.push([put(new T.CylinderGeometry(7, 7.6, 22, 7).rotateX(Math.PI / 2 - 0.2).translate(-48 + i * 19, 16 + k * 20, 12)), winter ? '#416e54' : GLASS[(i + k) % 3], 0.6], [put(new T.CircleGeometry(4, 7).translate(-48 + i * 19, 18.5 + k * 20, 23.6)), winter ? '#c9b98a' : '#a8926c']);
    }
  }
  parts.push([box(124, 6, 9, 0, 80, 0), '#6b4b36']);
  return parts;
};
const shelf = (v) => { // Weinregal, frei stehend
  const parts = [[box(150, 128, 4, 0, 0, -22), '#4b352c']];
  for (const x of [-75, 0, 75]) parts.push([box(6, 132, 44, x), '#6b4b36']);
  for (let k = 0; k < 5; k++) {
    parts.push([box(150, 5, 44, 0, 4 + k * 26, 0), '#7a563e']);
    if (k < 4) for (let i = 0; i < 7; i++) if ((i * 3 + k * 5 + v) % 7) parts.push(butt(-62 + i * 20.6, 18 + k * 26, 8, GLASS[(i + k + v) % 3]));
  }
  for (const x of [-48, -20, 30, 52]) parts.push(...bottle(x, 113, 0, GLASS[Math.abs(x) % 3], '#b08c48', 0.8));
  return parts;
};
/** Verkostung: Fass als Stehtisch oder langer Tisch mit Gläsern und Kerzen. */
const glass = (x, y, z, wine) => [[tube(4, 1, 1.4, x, y, z, 7), '#c9d2dc'], [tube(0.9, 0.9, 8, x, y + 1, z, 4), '#c9d2dc'], [tube(2.6, 4.4, 10, x, y + 9, z, 7), wine, 0.6]];
const tasting = (v, winter) => {
  const wine = winter ? [1.5, 1.15, 0.5] : '#7a2f42';
  const parts = [[box(170, 7, 62, 0, 44), '#8a6446'], [box(120, 1.4, 64, 0, 51), winter ? '#c9bfa8' : '#8a4f4c']];
  for (const x of [-72, 72]) parts.push([box(10, 44, 50, x), '#6b4b36']);
  for (const x of [-62, -34, 28, 60]) parts.push(...glass(x, 52, 14, wine), ...glass(x + 8, 52, -12, wine));
  parts.push(...bottle(-10, 52, -8, winter ? '#416e54' : '#6d3a44', winter ? '#c9a24a' : '#8a4f4c', 0.85), [tube(4.4, 4, 18, 10, 52, 4, 8), '#d8c9a8'], [lathe([[0, 70], [3, 75], [2, 81], [0, 88]], 7).translate(10, 0, 4), FLAME]);
  for (const z of [-48, 48]) parts.push([box(140, 5, 18, 0, 22, z), '#7a563e'], [box(8, 22, 14, -54, 0, z), '#6b4b36'], [box(8, 22, 14, 54, 0, z), '#6b4b36']);
  return parts;
};
/** Gläserturm (Saison) bzw. Traubenkörbe mit Käse (ganzjährig). */
const treat = (v, winter) => {
  const parts = [[tube(52, 52, 5, 0, 38, 0, 18), winter ? '#c9bfa8' : '#8a6446'], [tube(9, 7, 38, 0, 0, 0, 8), '#6b4b36'], [tube(30, 26, 5, 0, 0, 0, 12), '#6b4b36']];
  if (winter) {
    [7, 5, 3, 1].forEach((n, k) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const q = [27, 17, 8.5, 0][k];
        parts.push(...glass(Math.cos(a) * q, 43 + k * 19, Math.sin(a) * q, [1.7, 1.25, 0.5]));
      }
    });
    return parts;
  }
  for (const [x, z, c] of [[-20, 6, '#5f4478'], [18, 14, '#7c9455']]) {
    parts.push([tube(15, 19, 12, x, 43, z, 10), '#a5804c']);
    for (let i = 0; i < 11; i++) parts.push([ball(5, x + Math.cos(i * 2.4) * (i % 4) * 4, 57 + (i % 3) * 4, z + Math.sin(i * 2.4) * (i % 4) * 4, 6, 4), c]);
  }
  parts.push([new T.CylinderGeometry(17, 17, 12, 14, 1, false, 0.5, 5.3).translate(6, 49, -22), '#c9a95c'], ...bottle(-14, 43, -22, '#6d3a44', '#8a4f4c', 0.8));
  return parts;
};
/** Weinpresse mit Spindel. */
const press = () => {
  const parts = [[box(130, 14, 104), '#5f4436'], [tube(48, 48, 6, 0, 14, 0, 16), '#7a563e'], [tube(33, 33, 56, 0, 20, 0, 12), '#543a2c'], [tube(37, 37, 9, 0, 76, 0, 14), '#8a6446'], [tube(5, 5, 96, 0, 84, 0, 8), IRON], [box(112, 15, 20, 0, 134), '#6b4b36'], [box(128, 6, 6, 0, 168).rotateY(0.4), '#8a6446'], [ball(8, 0, 180, 0, 8, 6), IRON]];
  for (const x of [-52, 52]) parts.push([box(13, 136, 16, x, 14), '#6b4b36']);
  for (let i = 0; i < 16; i++) parts.push([box(9, 54, 4, 0, 20, 36).rotateY((i / 16) * TAU), i % 2 ? '#a87650' : '#986a48']);
  for (const y of [28, 60]) parts.push([new T.TorusGeometry(39, 2.4, 5, 18).rotateX(Math.PI / 2).translate(0, y, 0), IRON]);
  parts.push([tube(15, 18, 18, 62, 0, 60, 10), '#8a6446'], [tube(16, 16, 1, 62, 15, 60, 10), '#6d3a54']);
  return parts;
};
const pillar = () => [[box(66, 16, 66), '#5e4840'], [box(48, 128, 48, 0, 16), bricks('#7a5e50', '#5a453e')], [box(60, 9, 60, 0, 140), '#8a6c5a'], [box(56, 2, 56, 0, 149), '#3a2b2c'], [box(8, 4, 14, 0, 84, 30), IRON], [tube(5, 4.4, 16, 0, 88, 34, 8), '#d8c9a8'], [lathe([[0, 104], [3.2, 109], [2.2, 115], [0, 122]], 7).translate(0, 0, 34), FLAME]];
const candelabra = () => [[tube(19, 7, 8, 0, 0, 0, 12), '#96773c', 0.8], [tube(3, 3, 48, 0, 6, 0, 8), '#96773c', 0.8], [box(52, 3, 4, 0, 46), '#96773c', 0.8], ...[-24, 0, 24].flatMap((x) => [[tube(4.4, 4, 19, x, 50, 0, 8), '#d8c9a8'], [lathe([[0, 69], [3, 74], [2, 80], [0, 87]], 7).translate(x, 0, 0), FLAME]])];
const candle = () => [
  [lathe([[0, 0], [22, 0], [24, 5], [20, 6], [0, 6]], 14), '#96773c', 0.9],
  [tube(10, 9, 32, 0, 6, 0, 12), [1.5, 1.15, 0.7]],
  [lathe([[0, 38], [3.4, 43], [2.4, 50], [0, 58]], 8), FLAME],
];
const crate = (v, winter) => {
  const parts = [[box(110, 6, 78), '#79543a']];
  for (const s of [-1, 1]) {
    for (const y of [8, 28]) parts.push([box(110, 15, 5, 0, y, s * 37), '#96704c'], [box(5, 15, 78, s * 53, y, 0), '#8a6644']);
  }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) parts.push(...bottle(-39 + i * 26, 6, -24 + j * 24, winter ? '#355f49' : GLASS[(i + j + v) % 3], winter ? '#b8944a' : '#8a5a4c', 1.05));
  return parts;
};
const sack = () => [[blob(22, 26, 19, 0, 20, 0), '#8f7c5e'], [tube(7, 11, 12, 0, 40, 0, 8), '#8f7c5e'], [new T.TorusGeometry(7, 2, 4, 9).rotateX(Math.PI / 2).translate(0, 43, 0), '#5a4634'], [blob(24, 16, 18, 36, 13, 8), '#9a8768']];

// ---------- Halle ----------
/** Hallenwand mit Fensterband, Stahlträgern und Leitungen (Breite 300). */
function hallwall(v, winter) {
  const parts = [[box(300, 236, 24, 0, 0, -14), '#868cae'], [box(300, 52, 28, 0, 0, -13), '#666c90'], [box(300, 4, 30, 0, 52, -13), '#b59550'], [box(300, 4, 420, 0, 234, -230), '#2c2f48'], [box(18, 236, 14, -150, 0, 4), '#9299b8'], [box(300, 14, 16, 0, 206, 6), '#9299b8']];
  if (v < 2) for (const x of [-72, 72]) {
    parts.push([box(116, 88, 3, x, 104, -1), '#33385a']);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) parts.push([box(24, 24, 2, x - 40.5 + i * 27, 109 + k * 27, 1), (i * 5 + k * 3 + v * 2 + (x > 0 ? 1 : 0)) % 7 < 2 ? [1.0, 1.05, 1.3] : [0.3, 0.38, 0.62]]);
  } else { // Rolltor
    parts.push([box(190, 178, 6, 0, 0, 0), '#7a5f4c'], ...Array.from({ length: 9 }, (_, i) => [box(176, 15, 4, 0, 4 + i * 18.4, 3), i % 2 ? '#8d93ac' : '#7e849e']), ...[-88, 88].map((x) => [box(12, 60, 9, x, 0, 6), (px, y) => (Math.floor((y + px) / 14) % 2 ? '#b59550' : DARK)]), [box(60, 14, 5, 0, 184, 2), [3, 1.9, 0.6]]);
  }
  for (const [y, c] of [[84, '#8a5a50'], [70, '#5f7f8c']]) if (v < 2) parts.push([new T.CylinderGeometry(4, 4, 300, 6).rotateZ(Math.PI / 2).translate(0, y, 8), c]);
  parts.push([tube(19, 9, 11, 0, 190, 22, 10), DARK], [box(3, 3, 24, 0, 202, 12), DARK], [ball(6, 0, 189, 22, 8, 5), [6, 4.6, 2.8]]);
  if (winter && v < 2) for (let i = 0; i < 9; i++) parts.push([facet(new T.ConeGeometry(8, 15, 3).rotateX(Math.PI).scale(1, 1, 0.2)).translate(-134 + i * 33, 198 - 8 * Math.sin(((i + 0.5) / 9) * Math.PI), 16), ['#a8504a', '#b59550', '#4f7a94'][i % 3]]);
  return parts;
}
const BOXES = ['#96704c', '#6c7f94', '#a8705c', '#7c8a6c'];
/** Schwerlastregal; Saison: Raketen und Böller, sonst Kisten, Dosen und Rollen. */
function rack(v, winter) {
  const parts = [];
  for (const x of [-88, 0, 88]) for (const z of [-24, 24]) parts.push([box(6, 146, 6, x, 0, z), '#4d6f8c']);
  for (const y of [12, 58, 104]) {
    parts.push([box(182, 5, 54, 0, y), '#8d93ac'], [box(182, 7, 4, 0, y - 2, 26), '#b57f45']);
    for (let i = 0; i < 6; i++) {
      const x = -71 + i * 28.5;
      const k = (i * 5 + y + v * 3) % 7;
      if (k === 6) continue;
      if (winter && k < 3) for (const dx of [-7, 7]) parts.push(...rocketlet(x + dx, y + 5, 4, ['#a8504a', '#4f7a94', '#b59550', '#7c6a9c'][(i + v) % 4]));
      else if (k < 4) parts.push([box(24, 20 + ((i * 7) % 3) * 6, 36, x, y + 5), BOXES[(i + v) % 4]], [box(10, 8, 1, x, y + 11, 18.6), '#c9c2b0']);
      else if (k === 4) parts.push([tube(10, 10, 22, x, y + 5, 6, 10), ['#7c8a9c', '#a8705c'][i % 2]], [tube(10.6, 10.6, 3, x, y + 25, 6, 10), '#a6acc0']);
      else parts.push([new T.CylinderGeometry(13, 13, 26, 12).rotateX(Math.PI / 2).translate(x, y + 18, 4), '#a8705c'], [new T.CylinderGeometry(5, 5, 27, 8).rotateX(Math.PI / 2).translate(x, y + 18, 4), DARK]);
    }
  }
  return parts;
}
const rocketlet = (x, y, z, c) => [[tube(5.4, 5.4, 22, x, y, z, 7), c], [cone(6.8, 11, x, y + 22, z, 7), '#c9c2b0']];

/** Werkbank mit Schraubstock, Werkzeugwand und Lampe. */
const bench = (v, winter) => {
  const parts = [[box(176, 8, 70, 0, 56), '#9a704c'], [box(170, 6, 60, 0, 14), '#6d5040'], [box(176, 74, 4, 0, 64, -34), '#4d5a74']];
  for (const x of [-80, 80]) for (const z of [-28, 28]) parts.push([box(10, 56, 10, x, 0, z), '#6d5040']);
  parts.push([box(46, 30, 56, 48, 22, 4), '#8a4f4c'], [box(40, 2, 1, 48, 36, 32.6), DARK], [box(12, 3, 2, 48, 42, 33), '#c9cde4']);
  // Werkzeug an der Wand
  for (let i = 0; i < 7; i++) parts.push([box(4, 26 - (i % 3) * 5, 2, -72 + i * 15, 92 - (i % 2) * 6, -30), i % 2 ? '#a6acc0' : '#96704c'], ...(i % 2 ? [[box(11, 6, 3, -72 + i * 15, 112, -30), '#a6acc0']] : []));
  parts.push([new T.TorusGeometry(12, 3, 5, 12).translate(58, 106, -29), '#b59550'], [box(24, 15, 22, -58, 64, 16), '#6c7f94'], [box(8, 19, 20, -44, 64, 16), '#5c6078'], [box(28, 3, 3, -40, 74, 16), '#a6acc0'],
    [tube(9, 6, 4, 10, 64, -8, 8), DARK], [box(3, 40, 3, 10, 66, -8), DARK], [cone(13, 14, 20, 98, 2, 10), '#8a4f4c'], [ball(5, 20, 98, 2, 6, 4), [6, 4.6, 2.8]]);
  if (winter) for (let i = 0; i < 4; i++) parts.push(...rocketlet(-20 + i * 15, 64, 18, ['#a8504a', '#4f7a94', '#b59550', '#7c6a9c'][(i + v) % 4]));
  else parts.push([box(54, 3, 8, 0, 64, 18).rotateY(0.1), '#c9cde4'], [facet(new T.IcosahedronGeometry(9, 0)).translate(60, 72, 10), '#b59550']);
  return parts;
};
/** Drehbank. */
const lathing = (v) => {
  const c = ['#567a72', '#7a6a50'][v];
  return [[box(190, 40, 56), '#474b66'], [box(190, 14, 48, 0, 40), c], [box(54, 52, 56, -66, 46), c], [new T.CylinderGeometry(19, 19, 15, 14).rotateZ(Math.PI / 2).translate(-32, 78, 0), '#a6acc0'], [new T.CylinderGeometry(8, 8, 66, 10).rotateZ(Math.PI / 2).translate(6, 78, 0), '#96704c'], [box(32, 34, 40, 68, 54), c], [cone(8, 24, 0, 0, 0, 8).rotateZ(Math.PI / 2).translate(50, 78, 0), '#a6acc0'], [box(26, 20, 52, 6, 54), '#6e748f'],
    [new T.TorusGeometry(11, 2, 5, 12).translate(16, 64, 30), '#a6acc0'], [box(26, 18, 2, -66, 66, 29), DARK], ...[-8, 0, 8].map((x, i) => [ball(2.6, -66 + x, 75, 31, 6, 4), [[3, 0.5, 0.4], [0.5, 2.6, 1], [3, 2, 0.5]][i]]), [box(190, 5, 58, 0, 6), '#b59550']];
};
/** Rollenbahn (Länge 200) – die Kisten darauf fahren als eigenes Stück. */
const conveyor = () => [[box(200, 9, 58, 0, 34), '#3d4159'], [box(200, 3, 48, 0, 43), '#565b74'], ...[-29, 29].map((z) => [box(200, 13, 5, 0, 36, z), '#a07f45']), ...[-80, 0, 80].flatMap((x) => [-24, 24].map((z) => [box(8, 34, 8, x, 0, z), IRON])), ...Array.from({ length: 10 }, (_, i) => [box(3, 1.4, 46, -90 + i * 20, 45.6), '#6e748f'])];
const parcel = (v, winter) => [[box(46, 32, 38), '#96704c'], [box(47, 33, 8), winter ? '#a8504a' : '#b59a6c'], [box(8, 33, 39), winter ? '#a8504a' : '#b59a6c'], ...(winter ? rocketlet(-10, 32, 0, '#4f7a94').concat(rocketlet(10, 32, 0, '#b59550')) : [])];
const pallet = (v, winter) => {
  const parts = [];
  for (const z of [-32, 0, 32]) parts.push([box(92, 8, 9, 0, 0, z), '#6d5040'], [box(92, 4, 16, 0, 8, z), '#96704c']);
  if (v === 0) for (let k = 0; k < 2; k++) for (let i = 0; i < 4 - k; i++) parts.push([box(40, 28, 36, k ? (i - 1) * 24 : (i % 2 ? 22 : -22), 12 + k * 28, k ? 0 : i < 2 ? -19 : 19), BOXES[(i + k * 2) % 4]]);
  else if (v === 1) for (const [x, z] of [[-23, -20], [23, -20], [-23, 20], [23, 20]]) parts.push([tube(18, 18, 46, x, 12, z, 12), winter ? '#8a4f4c' : '#4d6f8c'], [tube(18.8, 18.8, 4, x, 26, z, 12), '#b59550'], [tube(15, 15, 1, x, 57.4, z, 10), '#343850']);
  else for (let i = 0; i < 5; i++) parts.push([box(96, 9, 14, 0, 12 + (i % 2) * 9, -30 + i * 15), i % 2 ? '#a87f58' : '#b88f66']);
  return parts;
};
/** Gabelstapler. */
const forklift = () => [[box(74, 28, 44, 0, 12), '#a8863f'], [box(26, 26, 44, -30, 34), '#a8863f'], [box(22, 10, 26, -6, 38), DARK], [box(5, 24, 26, -18, 42), DARK], ...[-20, 20].flatMap((z) => [[box(5, 54, 5, 22, 38, z), '#474b66'], [box(5, 54, 5, -32, 56, z), '#474b66']]), [box(64, 5, 46, -5, 100), '#474b66'], ...[-13, 13].flatMap((z) => [[box(6, 118, 7, 42, 4, z), '#474b66'], [box(48, 4, 8, 66, 8, z), '#a6acc0']]), [box(6, 9, 34, 42, 60), '#474b66'],
  ...[-26, 24].flatMap((x) => [-20, 20].map((z) => [new T.CylinderGeometry(13, 13, 10, 12).rotateX(Math.PI / 2).translate(x, 13, z), '#1f2130'])), [ball(4, -5, 106, 0, 7, 5), [5, 2.4, 0.4]], [tube(3, 2, 16, 18, 62, 0, 6), DARK]];
/** Startgerüst mit großer Rakete (Saison) bzw. Prüfstand mit Federn (ganzjährig). */
const testrig = (v, winter) => {
  const parts = [[box(170, 12, 100), '#5c6078'], [box(170, 3, 12, 0, 12, 40), (x) => (Math.floor(x / 14) % 2 ? '#b59550' : DARK)]];
  for (const x of [-62, -30]) for (const z of [-24, 8]) parts.push([box(6, 188, 6, x, 12, z), '#8a4f4c']);
  for (let k = 0; k < 6; k++) parts.push([box(38, 5, 5, -46, 34 + k * 31, 8), '#8a4f4c'], [box(44, 4, 4, 0, 0, 0).rotateZ(k % 2 ? 0.72 : -0.72).translate(-46, 50 + k * 28, 9), '#8a4f4c']);
  if (winter) {
    parts.push([lathe([[0, 30], [24, 30], [27, 40], [27, 132], [21, 158], [0, 192]], 16).translate(24, 0, 0), (x, y) => (y > 134 ? '#a8504a' : y > 100 && y < 112 ? '#b59550' : '#c9c2b0')], [tube(13, 19, 15, 24, 16, 0, 12), DARK], [new T.CircleGeometry(9, 14).translate(24, 120, 27.6), '#4f7a94'], ...[0, 1, 2, 3].map((k) => [box(3, 42, 26, 0, 14, 36).rotateY((k * Math.PI) / 2 + 0.6).translate(24, 0, 0), '#a8504a']), [box(40, 5, 8, -14, 96, 0), '#8d93ac'], [box(40, 5, 8, -14, 62, 0), '#8d93ac']);
  } else {
    parts.push([box(104, 13, 24, 6, 194, -8), '#8a4f4c'], [box(3, 70, 3, 30, 124, -8), '#a6acc0'], [lathe([[0, 72], [26, 74], [31, 84], [31, 104], [20, 122], [0, 126]], 14).translate(30, 0, -8), '#4d5168'], [tube(31.6, 31.6, 7, 30, 88, -8, 14), '#b59550'], [box(70, 20, 56, 30, 12, -8), '#6e748f'], [box(46, 14, 40, 30, 32, -8), '#a6acc0'], [box(6, 188, 6, 78, 12, -8), '#8a4f4c'], [new T.CircleGeometry(15, 16).translate(-46, 134, 13), '#c9c2b0'], [box(2, 13, 1, -46, 134, 14).rotateZ(0), '#a8504a']);
  }
  return parts;
};
/** Transportwagen auf Schienen. */
const trolley = (v, winter) => [[box(94, 8, 54, 0, 13), '#6e748f'], ...[-30, 30].flatMap((x) => [-22, 22].map((z) => [new T.CylinderGeometry(10, 10, 6, 10).rotateX(Math.PI / 2).translate(x, 9, z), '#23253a'])), [box(4, 38, 46, -46, 18), '#8a4f4c'],
  ...(winter ? [[tube(17, 17, 44, -16, 21, 0, 12), '#8a4f4c'], [tube(17.6, 17.6, 5, -16, 38, 0, 12), '#b59550'], [tube(17, 17, 44, 24, 21, 0, 12), '#4d6f8c'], [tube(17.6, 17.6, 5, 24, 38, 0, 12), '#b59550']] : [[box(38, 26, 40, -18, 21), '#96704c'], [box(30, 38, 34, 22, 21), '#7c8a6c']])];
/** Geschlossene Holzkiste; in der Feuerwerksfabrik schauen Raketen heraus. */
function chest(v, winter) {
  const [w, h, d] = [[84, 62, 72], [110, 50, 70]][v];
  const parts = [[box(w - 4, h - 2, d - 4), '#8a6446']];
  for (const s of [-1, 1]) {
    for (const y of [0, h - 11]) parts.push([box(w, 11, 3, 0, y, s * (d / 2 - 1)), '#6d4d38'], [box(3, 11, d, s * (w / 2 - 1), y, 0), '#6d4d38']);
    for (const x of [-w / 2 + 6, w / 2 - 6]) parts.push([box(11, h, 3, x, 0, s * (d / 2 - 0.5)), '#785742']);
  }
  if (winter) for (let i = 0; i < 6; i++) parts.push(...rocketlet((-1 + (i % 3)) * w * 0.27, h - 4, (i < 3 ? -1 : 1) * d * 0.2, ['#a8504a', '#4f7a94', '#b59550', '#7c6a9c'][(i + v) % 4]));
  else parts.push([box(w * 0.5, 1, 9, 0, h - 1.5, 0), '#a8504a']);
  return parts;
}
const reel = (v) => [
  ...[-24, 24].map((z) => [new T.CylinderGeometry(46, 46, 8, 16).rotateX(Math.PI / 2).translate(0, 46, z), z > 0 ? '#9a7450' : '#886444']),
  [new T.CylinderGeometry(33, 33, 42, 14).rotateX(Math.PI / 2).translate(0, 46, 0), ['#a05a4c', '#4d6f8c'][v]],
  [new T.CylinderGeometry(9, 9, 60, 8).rotateX(Math.PI / 2).translate(0, 46, 0), DARK],
];
/** Baustrahler auf Stativ. */
const worklight = () => [...[0, 1, 2].map((k) => [tube(2.4, 2, 44, 0, 0, 0, 5).rotateX(0.5).translate(0, 0, -21).rotateY((k * TAU) / 3), DARK]), [tube(2.6, 2.6, 44, 0, 32, 0, 6), '#8d93ac'], [box(46, 26, 12, 0, 70), '#b59550'], [box(38, 18, 1, 0, 74, 6.6), [7, 5.2, 3]], [box(38, 1, 8, 0, 96), DARK]];
/** Wandlüfter mit Schacht; das Rad dreht sich als eigenes Stück (blades). */
const vent = () => [[box(132, 132, 26, 0, 40), '#4d5470'], [new T.TorusGeometry(54, 6, 6, 24).translate(0, 106, 15), '#8d93ac'], [new T.CircleGeometry(52, 24).translate(0, 106, 13.6), '#1d2036'], [box(20, 40, 20, -46), IRON], [box(20, 40, 20, 46), IRON], [box(132, 6, 28, 0, 170), '#b59550']];
const blades = () => [...[0, 1, 2, 3, 4].map((k) => [box(20, 46, 3, 0, 4).rotateY(0.5).rotateZ((k / 5) * TAU), '#8d93ac']), [new T.CylinderGeometry(9, 9, 9, 10).rotateX(Math.PI / 2), '#b59550']];
const cone3 = () => [[box(22, 3, 22), '#2f3148'], [cone(8, 30, 0, 3, 0, 8), (x, y) => (y > 11 && y < 20 ? '#c9c2b0' : '#b0673f')]];
const gears = () => [[0, 46, 42, 14, '#8d93ac'], [66, 34, 28, 10, '#a07f45']].flatMap(([x, y, r, n, c]) => [[new T.CylinderGeometry(r - 6, r - 6, 12, 18).rotateX(Math.PI / 2).translate(x, y, 0), c], [new T.CylinderGeometry(r * 0.3, r * 0.3, 16, 10).rotateX(Math.PI / 2).translate(x, y, 0), DARK], ...Array.from({ length: n }, (_, i) => [box(7, 9, 11, 0, r - 8).rotateZ((i / n) * TAU).translate(x, y, 0), c])]);

const CANDLE = '#ff9a45';
export const INDOOR = {
  vault: { rad: 150, h: 236, len: 280, parts: vault, facing: true, variants: 3, lights: () => [[-122, 146, 34, CANDLE, 0.5, 130], [122, 146, 34, CANDLE, 0.5, 130]] },
  barrel: { rad: 46, h: 92, parts: () => barrelParts(44, 92, 16), material: paintedWood, many: true },
  kegs: { rad: 104, h: 124, parts: kegs, facing: true, variants: 2 },
  riddling: { rad: 70, h: 92, parts: riddling, facing: true },
  wineshelf: { rad: 84, h: 160, parts: shelf, facing: true, variants: 2 },
  tasting: { rad: 98, h: 100, parts: tasting, facing: true, lights: () => [[10, 80, 4, CANDLE, 0.6, 170]] },
  treat: { rad: 54, h: 120, parts: treat, facing: true, lights: (v, winter) => (winter ? [[0, 90, 10, '#ffc070', 0.35, 170]] : []) },
  press: { rad: 84, h: 186, parts: press, facing: true },
  pillar: { rad: 48, h: 152, parts: pillar, facing: true, lights: () => [[0, 112, 40, CANDLE, 0.7, 150]] },
  candelabra: { rad: 26, h: 88, parts: candelabra, shadow: false, facing: true, lights: () => [[0, 78, 0, CANDLE, 1, 180]] },
  candle: { rad: 24, h: 58, parts: candle, shadow: false, lights: () => [[0, 50, 0, CANDLE, 1, 160]] },
  crate: { rad: 60, h: 66, parts: crate, material: lacquered, variants: 2 },
  sack: { rad: 34, h: 50, parts: sack },
  hallwall: { rad: 160, h: 236, len: 300, parts: hallwall, facing: true, variants: 3, lights: () => [[0, 180, 60, '#ffd9a0', 1.1, 150]] },
  rack: { rad: 98, h: 146, parts: rack, facing: true, variants: 2 },
  bench: { rad: 92, h: 138, parts: bench, facing: true, variants: 2, lights: () => [[20, 94, 10, '#ffd9a0', 0.55, 130]] },
  lathing: { rad: 98, h: 98, parts: lathing, facing: true, variants: 2 },
  conveyor: { rad: 100, h: 50, len: 200, parts: conveyor },
  parcel: { rad: 0, h: 0, parts: parcel },
  pallet: { rad: 58, h: 70, parts: pallet, variants: 3 },
  forklift: { rad: 74, h: 122, parts: forklift },
  testrig: { rad: 98, h: 206, parts: testrig, facing: true },
  trolley: { rad: 54, h: 66, parts: trolley },
  chest: { rad: 58, h: 96, parts: chest, variants: 2 },
  reel: { rad: 52, h: 92, parts: reel, variants: 2 },
  worklight: { rad: 24, h: 98, parts: worklight, facing: true, shadow: false, lights: () => [[0, 82, 8, '#ffc27a', 1, 170]] },
  vent: { rad: 74, h: 176, parts: vent, facing: true },
  blades: { rad: 0, h: 0, parts: blades },
  cone: { rad: 14, h: 34, parts: cone3, shadow: false },
  gears: { rad: 62, h: 92, parts: gears, facing: true },
};
