// Ziele, Flaschen und Korken als Körper. Größen wie die 2D-Sprites (render.js): Umriss von vorn fast deckungsgleich.
// Einheit = Bühnen-px, y zeigt nach oben, Ursprung wie im 2D-Bild (Mitte des Trefferkreises, Flasche: Boden).
import * as T from '../../../vendor/three.module.min.js';
import { BANG, LABEL } from './print.js';
import { SELF, Mesh, lathe, at, tube } from './mesh.js';

const GOLD = '#FFD23F';
const CREAM = '#FFF4DC';
const RIM = 4;
const TAU = Math.PI * 2;
const ball = (r, a = 20, b = 14) => new T.SphereGeometry(r, a, b);
const disc = (r, n = 14) => new T.CircleGeometry(r, n);
const pipe = (r1, r2, h, n = 14) => new T.CylinderGeometry(r1, r2, h, n);
const slab = (shape, depth, bevel, curve = 5) => new T.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: curve }).translate(0, 0, -depth / 2);

/** Hülle des Ballons: weiß, die Farbe kommt je Stück dazu. */
export function balloon() {
  const n = new Mesh();
  const shape = [[0.5, -55], [10, -50], [22, -41], [33, -28], [41, -12], [45, 5], [43.5, 22], [37, 37], [26, 48], [13, 54.5], [0.5, 56]];
  n.add(lathe(shape, 26), '#ffffff', { shine: 1, rim: RIM, m: at(0, 0, 0, 0, 0, 0, [1, 1, 0.8]) });
  n.add(lathe([[10, -68], [6, -63], [3, -54]], 10), '#ffffff', { rim: 3, light: 0.9 });
  return n.done();
}

/** Schnur und aufgeklebter Papierglanz. */
export function balloonString() {
  const n = new Mesh();
  n.add(tube([[0, -66, 0], [-8, -88, 3], [8, -112, -2], [-4, -142, 0]], 2.2, 12, 5), '#D9D3EE', { rim: 1.4 });
  const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(-0.42, -0.46, 0.45));
  n.add(disc(1, 16), CREAM, { m: m.multiply(at(0, 0, 45.5, 0, 0, 0, [7.5, 16, 1])), shine: SELF });
  return n.done();
}

/** Gefalteter Papierstern mit Gesicht. */
export function star(r = 51, depth = 20, color = GOLD, face = true) {
  const n = new Mesh();
  const g = new T.BufferGeometry();
  const p = [];
  for (let i = 0; i < 10; i++) {
    const at = (k) => { const a = Math.PI / 2 + (k * Math.PI) / 5; const q = k % 2 ? r * 0.5 : r; return [Math.cos(a) * q, Math.sin(a) * q, 0]; };
    p.push(0, 0, depth, ...at(i), ...at(i + 1), 0, 0, -depth, ...at(i + 1), ...at(i));
  }
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  n.add(g, color, { shine: 0.4, light: face ? 1.18 : 1, rim: face ? RIM + 1 : 2.5 });
  if (face) {
    for (const x of [-11, 11]) n.add(ball(4.8, 10, 8), '#1B1630', { m: at(x, 5, depth - 6, 0, 0, 0, [1, 1.15, 0.9]), shine: 0.6 });
    for (const x of [-20, 20]) n.add(ball(4.2, 8, 6), '#FF9D5C', { m: at(x, -5, depth - 10, 0, 0, 0, [1.2, 0.8, 0.7]) });
    const mouth = Array.from({ length: 7 }, (_, i) => { const a = -0.35 - (i / 6) * 2.44; return [Math.cos(a) * 9.5, Math.sin(a) * 9.5 - 3, depth - 1.5]; });
    n.add(tube(mouth, 1.9, 10, 5), '#1B1630');
  }
  return n.done();
}

/** Böller: stachelig, Warnstreifen, Papierschild. Mitte des Körpers 12 px unter der Lunte, wie im Sprite. */
export function bomb() {
  const n = new Mesh();
  const R = 37;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    n.add(new T.ConeGeometry(8, 17, 7), '#C3BBF5', { m: at(Math.cos(a) * (R + 5), Math.sin(a) * (R + 5), 0, 0, 0, a - Math.PI / 2), rim: 3, shine: 0.2 });
  }
  for (const [x, y] of [[-0.42, 0.62], [0.42, 0.62], [-0.42, -0.62], [0.42, -0.62]]) {
    const m = new T.Matrix4().lookAt(new T.Vector3(x, y, 0.72), new T.Vector3(), new T.Vector3(0, 1, 0)).multiply(at(0, 0, R + 4, Math.PI / 2));
    n.add(new T.ConeGeometry(7, 14, 7), '#C3BBF5', { m, rim: 2.5, shine: 0.2 });
  }
  n.add(ball(R, 26, 18), '#2A2460', { rim: RIM, shine: 0.45 });
  // Band mit schrägen Warnstreifen
  const band = new T.CylinderGeometry(R + 0.8, R + 0.8, 29, 48, 2, true).toNonIndexed();
  const pos = band.attributes.position;
  for (let i = 0; i < pos.count; i += 6) {
    const f = Math.floor((i / 6) % 48 / 3) % 2 ? '#F2453B' : '#FFD23F';
    const piece = new T.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) piece.setAttribute(k, new T.BufferAttribute(band.attributes[k].array.slice(i * band.attributes[k].itemSize, (i + 6) * band.attributes[k].itemSize), band.attributes[k].itemSize));
    const q = piece.attributes.position;
    for (let k = 0; k < 6; k++) { const a = q.getY(k) * 0.011; const [x, y, z] = [q.getX(k), q.getY(k), q.getZ(k)]; const s = Math.sqrt(R * R - y * y) / R; q.setXYZ(k, (x * Math.cos(a) + z * Math.sin(a)) * s, y, (z * Math.cos(a) - x * Math.sin(a)) * s); }
    n.add(piece, f, { shine: 0.2, light: 1.15 });
  }
  n.add(new T.CylinderGeometry(R + 3, R + 3, 21, 10, 1, true, -0.66, 1.32), '#ffffff', { print: BANG });
  n.add(pipe(12, 13, 14), '#6B62A0', { m: at(0, R + 3), rim: 3, shine: 0.6 });
  n.add(tube([[0, R + 8, 0], [3, R + 19, 2], [13, R + 25, 2], [26, R + 23, 0]], 3.2, 10, 6), '#E2BD84', { rim: 2.5 });
  return n.done();
}

export function clover() {
  const n = new Mesh();
  const s = new T.Shape();
  s.moveTo(0, 2);
  s.bezierCurveTo(-13, 12, -23, 22, -17, 34);
  s.bezierCurveTo(-13, 42, -3, 40, 0, 29);
  s.bezierCurveTo(3, 40, 13, 42, 17, 34);
  s.bezierCurveTo(23, 22, 13, 12, 0, 2);
  const leaf = slab(s, 5, 2.6, 6);
  const vein = tube([[0, 6, 6], [0, 20, 6]], 1.2, 2, 4);
  for (let i = 0; i < 4; i++) {
    const m = at(0, 0, 0, 0, 0, (i * Math.PI) / 2 + Math.PI / 4).multiply(at(0, 0, 0, 0.22, 0, 0, 1.08));
    n.add(leaf, i % 2 ? '#46CF8A' : '#3FBF7F', { m, rim: RIM, shine: 0.5 });
    n.add(vein, '#B9F2CF', { m });
  }
  n.add(tube([[0, 0, -3], [8, -24, -3], [3, -47, 0]], 3.6, 8, 6), '#2E9C6A', { rim: 3 });
  return n.done();
}

/** Glücksschwein, schaut nach rechts (+x). */
export function pig() {
  const n = new Mesh();
  const pink = '#FF9DB8';
  const dark = '#EC7698';
  for (const [x, z] of [[-28, 14], [-20, -14], [22, 14], [30, -14]]) n.add(pipe(7.5, 6.5, 26, 10), dark, { m: at(x, -34, z), rim: 3 });
  n.add(ball(1, 26, 18), pink, { m: at(-2, -3, 0, 0, 0, 0, [53, 37, 34]), rim: RIM, shine: 0.55 });
  n.add(ball(28, 22, 16), pink, { m: at(43, 8, 6), rim: RIM, shine: 0.55 });
  for (const z of [1, 1.0001]) n.add(new T.ConeGeometry(11, 25, 9), dark, { m: at(z === 1 ? 33 : 46, 38, z === 1 ? 18 : -10, 0.25, 0, z === 1 ? 0.25 : -0.2, [1, 1, 0.5]), rim: 3 });
  n.add(pipe(13, 14, 13, 16), '#FF7FA3', { m: at(69, 3, 9, 0, -0.35, 0).multiply(at(0, 0, 0, 0, 0, Math.PI / 2, [1, 1, 0.85])), rim: 3, shine: 0.6 });
  for (const [y, z] of [[4, 14], [4, 5]]) n.add(ball(2.6, 8, 6), '#1B1630', { m: at(76 - (z - 9) * 0.35, y, z + 1.5) });
  n.add(ball(5, 10, 8), '#1B1630', { m: at(52, 17, 30), shine: 0.9 });
  n.add(ball(1.7, 6, 5), '#ffffff', { m: at(53.5, 19, 34.6), shine: SELF });
  n.add(ball(5, 10, 8), '#1B1630', { m: at(60, 16, -16), shine: 0.9 });
  n.add(disc(5, 10), '#FF6F97', { m: at(41, 1, 33.6, 0, -0.1, 0) });
  const curl = Array.from({ length: 12 }, (_, i) => { const a = i * 0.62; return [-54 - i * 1.6, 2 + Math.sin(a) * 6.5, Math.cos(a) * 6.5]; });
  n.add(tube(curl, 2.8, 26, 6), dark, { rim: 2.5 });
  // Kleeblatt im Mund
  for (let i = 0; i < 4; i++) n.add(ball(5.6, 8, 6), '#3FCB82', { m: at(63 + Math.cos(i * 1.571 + 0.6) * 5.5, -17 + Math.sin(i * 1.571 + 0.6) * 5.5, 24, 0, 0, 0, [1, 1, 0.5]), rim: 2 });
  return n.done();
}

/** Flügel des Schweins: gefaltetes Papier, Ansatz im Ursprung, zeigt nach hinten oben. */
export function wing() {
  const s = new T.Shape();
  s.moveTo(4, -4);
  s.bezierCurveTo(-4, 42, -44, 60, -62, 44);
  s.bezierCurveTo(-52, 40, -54, 28, -46, 26);
  s.bezierCurveTo(-46, 16, -36, 12, -30, 12);
  s.bezierCurveTo(-28, 0, -10, -10, 4, -4);
  const n = new Mesh();
  n.add(slab(s, 2, 2, 6), '#FFF6E2', { rim: 3 });
  for (const p of [[[-6, 6, 4], [-26, 30, 4], [-46, 40, 4]], [[-8, 2, 4], [-22, 14, 4], [-38, 24, 4]]]) n.add(tube(p, 1.2, 6, 4), '#D8C6A0');
  return n.done();
}

/** Sektschale (Mitte wie im Sprite, Fuß 35 px darunter). */
export function glass() {
  const n = new Mesh();
  const shape = [[0.1, -36], [18, -35.5], [18, -33], [3.4, -29], [3, -6], [10, -4], [22, 3], [30, 14], [33.5, 27], [33.5, 28.5], [31, 28.5], [30, 24]];
  n.add(lathe(shape, 22), (x, y) => (y > 20 || y < -5 ? '#DDF1FB' : y > 15 ? '#FFF2B8' : '#FFD766'), { rim: 3.2, shine: 0.6, light: 1.3 });
  n.add(disc(30, 20), '#FFE98F', { m: at(0, 23, 0, -Math.PI / 2), shine: 0.8 });
  for (const [x, y, r] of [[-13, 9, 2.6], [5, 13, 2.2], [14, 11, 2.8], [-3, 5, 2]]) n.add(ball(r, 8, 6), '#FFFBE8', { m: at(x, y, 24 + y * 0.35 - Math.abs(x) * 0.42), shine: SELF });
  return n.done();
}

export function tray() {
  const n = new Mesh();
  n.add(lathe([[0.1, -5], [96, -5], [112, 1], [113, 4], [108, 4], [98, 0], [0.1, 0]], 36), '#D7DCEF', { rim: 3.5, shine: 1, m: at(0, 0, 0, 0, 0, 0, [1, 1, 0.42]) });
  return n.done();
}

export function cork() {
  const n = new Mesh();
  n.add(lathe([[0.1, -23], [11, -22.5], [12.4, -19], [11.5, 1], [18.5, 4], [19.5, 10], [16, 17], [8, 21], [0.1, 22]], 18), (x, y) => (y > 2 ? '#E9BC6C' : '#D79D4E'), { rim: 3.6 });
  n.add(lathe([[12.4, -3], [13.4, -1.5], [12.4, 0]], 18), '#E3E6F2', { shine: 1 });
  const specks = [[0.2, -12], [-0.5, -8], [0.75, -7], [-0.2, 12], [0.5, 10], [-0.9, -15], [2.4, -10], [3.4, -14], [4.3, -7], [3, 11], [4, 9]];
  for (const [a, y] of specks) { const r = y > 0 ? 18.2 : 11.9; n.add(disc(1.9, 6), '#8A5426', { m: at(Math.sin(a) * r, y, Math.cos(a) * r, 0, a, 0) }); }
  return n.done();
}

/** Sektflasche in Spielerfarbe, Ursprung = Boden. */
export function bottle(i, color) {
  const n = new Mesh();
  const body = [[0.1, 0], [34, 0], [39, 4], [40, 10], [40, 122], [38.5, 136], [34, 149], [26, 163], [19, 177], [15.6, 192], [15, 226], [0.1, 227]];
  n.add(lathe(body, 30), '#24855B', { rim: RIM, shine: 1 });
  n.add(lathe([[19.8, 172], [18.4, 180], [17.4, 192], [17.2, 214], [18.6, 216], [18.6, 226], [16, 230], [11, 230]], 24), color, { rim: 3.4, shine: 0.75 });
  for (const y of [186, 194, 202]) n.add(new T.TorusGeometry(17.6 + (194 - y) * 0.03, 0.9, 5, 24), color, { m: at(0, y, 0, Math.PI / 2 + 0.06), light: 0.62 });
  n.add(new T.CylinderGeometry(41, 41, 76, 18, 1, true, -1.28, 2.56), '#ffffff', { m: at(0, 77), print: LABEL(i) });
  // Papierglanz links wie im 2D-Bild
  const glanz = (y0, y1, a, w, r) => { const g = new T.CylinderGeometry(r, r, y1 - y0, 3, 1, true, a, w); n.add(g, '#C6F5DC', { m: at(0, (y0 + y1) / 2), light: 0.8, shine: SELF }); };
  glanz(118, 133, -0.92, 0.17, 40.3);
  glanz(12, 34, -0.92, 0.17, 40.4);
  // Schaumkrone
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU; n.add(ball(5.2 + ((k * 7) % 4), 9, 7), '#FFF8E4', { m: at(Math.sin(a) * 14.5, 229 - ((k * 5) % 3) * 2, Math.cos(a) * 14.5), rim: 2 }); }
  return n.done();
}

/** Strahlen rund um die Mündung. */
export function flash() {
  const n = new Mesh();
  for (let i = 0; i < 9; i++) n.add(new T.ConeGeometry(5.5, 34, 5), i % 2 ? '#FFD23F' : '#FFF1C2', { m: at(0, 0, 0, 0, 0, (i / 9) * TAU + 0.2).multiply(at(0, 44)), shine: SELF, rim: 2.6 });
  return n.done();
}

/** Gezackter Knallstern aus zwei Lagen Pappe. */
export function burst() {
  const n = new Mesh();
  const spikes = (r, inn, k, rot) => Array.from({ length: k * 2 }, (_, i) => { const a = rot + (i * Math.PI) / k; const q = i % 2 ? r * inn : r * (i % 4 ? 0.9 : 1.06); return [Math.cos(a) * q, Math.sin(a) * q]; });
  n.cut(spikes(138, 0.62, 12, 0.1), -12, 12, '#FF8A2E', { rim: 6, light: 1.25 });
  n.cut(spikes(96, 0.64, 10, 0.4), 14, 12, '#FFD23F', { rim: 5, light: 1.25 });
  return n.done();
}

export function puff() {
  const n = new Mesh();
  n.add(new T.IcosahedronGeometry(38, 2), '#A79FD2', { rim: 3.5 });
  return n.done();
}

/** Ring mit Tuscherand (Farbe je Stück), Radius 1. */
export function ring(width, notches = false) {
  const n = new Mesh();
  const t = (r, d, f, z) => n.add(new T.RingGeometry(r - d, r + d, 40, 1), f, { m: at(0, 0, z), shine: SELF });
  t(1, width * 1.9, '#1B1630', 0);
  t(1, width, '#ffffff', 0.01);
  if (notches) for (let i = 0; i < 4; i++) for (const [w, l, f, z] of [[0.17, 0.52, '#1B1630', 0.005], [0.1, 0.42, '#ffffff', 0.012]]) n.add(new T.PlaneGeometry(l, w), f, { m: at(0, 0, z, 0, 0, Math.PI / 4 + (i * Math.PI) / 2).multiply(at(1)), shine: SELF });
  return n.done();
}

/** Gestrichelter Glücksring um die Flasche. */
export function luckyRing() {
  const n = new Mesh();
  for (let i = 0; i < 16; i++) n.add(new T.TorusGeometry(108, 5, 6, 5, TAU / 27), '#4BE093', { m: at(0, 0, 0, 0, 0, (i / 16) * TAU), rim: 2.6, light: 1.2, shine: 0.5 });
  return n.done();
}

export const dot = () => new Mesh().add(ball(8, 12, 8), '#ffffff', { rim: 2.6, shine: 0.5 }).done();
