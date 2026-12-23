// Die Dachterrasse als Papp-Bühne: Himmel in Lagen, Stadt in drei Ebenen, Geländer, Theke. Gebaut wird in Bühnen-px; hang()
// rückt eine Lage nach hinten und macht sie passend größer, damit sie im Bild genau dort bleibt.
// Ganzjährig: warme Lichterkette, Blumenkästen, Kräutertöpfe. Silvester: dazu Schnee, Wimpel, Schild, Konfetti.
// Alles hier ist nachtblau und gedämpft: Bunt und hell sind nur die Ziele (scene.js), und nichts hängt davor.
import * as T from '../../../vendor/three.module.min.js';
import { WOOD, SIGN, WHITE, random } from './print.js';
import { SELF, INK, Mesh, at, lathe, rgb, tube } from './mesh.js';
import { star } from './bodies.js';

const PARTY = ['#FFD23F', '#FF5FA2', '#2ED3E6', '#FFF4DC', '#B38CFF'];
const circle = (r, n = 40, x = 0, y = 0) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, y + Math.sin((i / n) * Math.PI * 2) * r]);
/** Bühnen-px (y nach unten) → Einheiten (Theke = 0, y nach oben). */
const X = (x) => x - 960;
const Y = (y) => 872 - y;

/**
 * @param {(z:number, mesh:Mesh, o?:{casts?:boolean, sky?:boolean}) => void} hang hängt ein Netz in Tiefe z auf.
 *   casts: wirft Schatten; sky: Himmel, fängt keine Schatten auf
 * @param {boolean} season
 * @returns {Generator<void, number[][]>} Stellen mit Lichtschein: [x, y, z, Größe, r, g, b]
 */
export function* buildSet(hang, season) {
  const r = random(2027);
  const lights = [];
  yield* sky(hang, r, lights);
  yield* town(hang, r, -640, { base: 700, height: [70, 210], width: [84, 150], colors: ['#4252A0', '#3C4B96', '#485AA8'], glow: '#8FA3EA', density: 0.16, fw: 9, fh: 12, light: 1, tower: lights });
  yield* town(hang, r, -520, { base: 760, height: [70, 200], width: [90, 170], colors: ['#35448F', '#2F3D84', '#3B4A97'], glow: '#FFC766', density: 0.2, fw: 11, fh: 15, light: 0.9 });
  yield* town(hang, r, -410, { base: 790, height: [30, 135], width: [110, 200], colors: ['#222C66', '#1E285E', '#28336F'], glow: '#FFD27A', density: 0.34, fw: 13, fh: 18, light: 1.05, roof: true });
  yield* railing(hang, r, season);
  if (season) yield* bunting(hang, r);
  yield* bulbs(hang, r, lights, season);
  if (season) yield* sign(hang);
  yield* counter(hang, r, lights, season);
  return lights;
}

function* sky(hang, r, lights) {
  const n = new Mesh();
  // Rückwand mit Strahlen wie beim Podest
  n.quad([-1300, -200, 0], [1300, -200, 0], [1300, 1100, 0], [-1300, 1100, 0], '#202C6E');
  const [cx, cy] = [0, 180];
  for (let i = 0; i < 28; i += 2) {
    const [a, b] = [i, i + 1].map((k) => (k / 28) * Math.PI * 2 + 0.05);
    const p = (w, q) => [cx + Math.cos(w) * q, cy + Math.sin(w) * q, 1];
    n.quad(p(a, 40), p(a, 1700), p(b, 1700), p(b, 40), '#25337C');
  }
  for (let i = 0; i < 120; i++) {
    const [x, y, s] = [X(r() * 1920), Y(-90 + r() * 560), 1 + r() * 1.7];
    n.quad([x - s, y - s, 2], [x + s, y - s, 2], [x + s, y + s, 2], [x - s, y + s, 2], '#D8E0FF', { shine: SELF, light: 0.35 + r() * 0.5 });
  }
  hang(-900, n, { casts: false, sky: true });
  yield;
  // Mond aus zwei Papplagen
  const m = new Mesh();
  const [mx, my] = [X(1700), Y(196)];
  m.cut(circle(92, 48, mx, my), 0, 6, '#3A4DA6', { rim: 0 });
  m.cut(circle(62, 44, mx, my), 22, 12, '#FFEDB4', { light: 0.9, rim: 4 });
  for (const [dx, dy, q] of [[-20, 16, 13], [18, -18, 10], [22, 22, 8], [-12, -28, 7]]) m.add(new T.CircleGeometry(q, 18), '#DFC27A', { light: 0.9, m: at(mx + dx, my + dy, 34.6) });
  hang(-840, m, { casts: false, sky: true });
  lights.push([mx, my, -780, 260, 0.13, 0.12, 0.09]);
  yield;
  // Papierwolken in zwei Tiefen
  for (const [z, base, color, lift, f, p] of [[-800, 520, '#293A88', 34, 0.0088, 0.6], [-720, 610, '#32458F', 30, 0.0113, 2.1]]) {
    const w = new Mesh();
    const poly = [[-1250, -100], [1250, -100]];
    for (let i = 70; i >= 0; i--) {
      const x = -1250 + (2500 * i) / 70;
      poly.push([x, Y(base) + Math.abs(Math.sin(x * f + p)) * lift + Math.sin(x * 0.0021 + p) * lift * 0.9]);
    }
    w.cut(poly, 0, 10, color, { rim: 0, edge: '#7C90DA' });
    hang(z, w, { casts: false, sky: true });
    yield;
  }
  // Gefaltete Sterne an Fäden: silbrig-blau und klein, nie mit den goldenen Zielen zu verwechseln
  const s = new Mesh();
  const g = star(1, 0.32, '#B9C4F2', false);
  for (const [x, y, q] of [[100, 250, 17], [330, 170, 13], [560, 300, 15], [700, 205, 11], [1240, 235, 15], [1420, 330, 12], [1560, 120, 13], [1850, 330, 16], [180, 400, 11]]) {
    s.within(at(X(x), Y(y), 0, 0, r() * 0.6 - 0.3, r() * 0.6 - 0.3, q), () => smallStar(g, s));
    s.quad([X(x) - 0.8, Y(y) + q, -2], [X(x) + 0.8, Y(y) + q, -2], [X(x) + 0.8, 1010, -2], [X(x) - 0.8, 1010, -2], '#7E8CCB');
  }
  g.dispose();
  hang(-760, s, { casts: false, sky: true });
  yield;
}

/** Stern ohne seine Tuschehülle übernehmen (bei so kleinen Teilen wäre sie zu dick): Die ersten 60 Ecken sind der Körper. */
function smallStar(g, n) {
  const { position, normal } = g.attributes;
  const v = new T.Vector3();
  const N = new T.Matrix3().getNormalMatrix(n.frame);
  const c = rgb('#B9C4F2');
  for (let i = 0; i < 60; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(n.frame);
    n.pos.push(v.x, v.y, v.z);
    v.fromBufferAttribute(normal, i).applyMatrix3(N).normalize();
    n.nor.push(v.x, v.y, v.z);
    n.uv.push(WHITE[0], WHITE[1]);
    n.col.push(c[0], c[1], c[2]);
    n.shine.push(0);
  }
}

/** Dachform eines Hauses zwischen a und b, von rechts oben nach links. */
function roofline(kind, a, b, h, roof) {
  const w = b - a;
  if (kind === 0) return [[a + w / 2, h + w * 0.34], [a, h]]; // Giebel
  if (kind === 1) return [[b - w * 0.28, h], [b - w * 0.28, h + 24], [a + w * 0.28, h + 24], [a + w * 0.28, h], [a, h]]; // Aufbau
  if (kind === 2) return [[b - w * 0.22, h], [b - w * 0.22, h + 18], [b - w * 0.36, h + 18], [b - w * 0.36, h + 44], [b - w * 0.4, h + 44], [b - w * 0.4, h + 18], [a + w * 0.3, h + 18], [a + w * 0.3, h], [a, h]]; // Antenne
  if (kind === 3) return [[a, h + w * 0.26]]; // Pultdach
  if (kind === 4 && roof) return [[b - 18, h], [b - 18, h + 26], [b - 40, h + 26], [b - 40, h], [a, h]]; // Schornstein
  if (kind === 5) return [[b - w * 0.14, h + 13], [a + w * 0.14, h + 13], [a, h]]; // abgeschrägt
  return [[a, h]];
}

/** Häuserzeile: jedes Haus ein eigenes Stück Pappe, leicht versetzt. */
function* town(hang, r, z, { base, height, width, colors, glow, density, fw, fh, light, roof = false, tower = null }) {
  const n = new Mesh();
  if (tower) tvTower(n, tower);
  for (let i = 0, x = -1130; x < 1130; i++) {
    const w = width[0] + r() * (width[1] - width[0]);
    const h = Y(base) + height[0] + r() * (height[1] - height[0]);
    const [a, b] = [x, x + w];
    const d = (i % 2) * 14 + (i % 3) * 5;
    n.cut([[a, -60], [b, -60], [b, h], ...roofline(Math.floor(r() * 6), a, b, h, roof)], d, 15, colors[Math.floor(r() * colors.length)], { light, rim: 3.4, edge: '#C9A27A', edgeLight: 0.85 });
    // Fenster in Reihen; manche leuchten, die übrigen sind dunkle Ausschnitte
    const cols = Math.max(2, Math.floor((w - 26) / (fw * 2.3)));
    const step = (w - 26) / cols;
    for (let k = 0; k < cols; k++) {
      for (let y = h - fh - 16; y > 78; y -= fh * 2.05) {
        const on = r() < density;
        if (!on && r() < 0.35) continue;
        const [wx, zz] = [a + 13 + step * (k + 0.5) - fw / 2, d + 15.7];
        n.quad([wx, y, zz], [wx + fw, y, zz], [wx + fw, y + fh, zz], [wx, y + fh, zz], on ? glow : INK, { shine: on ? SELF : 0, light: on ? 0.62 + r() * 0.3 : 1.7 });
      }
    }
    x += w + (roof ? 4 + r() * 40 : r() * 8);
    yield;
  }
  hang(z, n, { casts: false, sky: true });
  yield;
}

function tvTower(n, lights) {
  const [x, f] = [X(486), '#5C6EC4'];
  n.within(at(x, 0, -14), () => {
    n.add(lathe([[13, 100], [9, 330], [7, 372]], 14), f, { rim: 3 });
    n.add(lathe([[7, 368], [24, 380], [38, 398], [40, 408], [34, 424], [16, 436], [7, 440]], 22), '#7485D6', { rim: 3.4 });
    n.add(lathe([[40.6, 401], [41, 411]], 22), '#FFD27A', { shine: SELF, light: 0.85 });
    n.add(lathe([[6, 436], [4.5, 500], [2.5, 502], [2, 600]], 10), '#EDEFFA', { rim: 2.6, light: 0.8 });
    for (const y of [520, 556]) n.add(lathe([[4.4, y], [4.4, y + 16]], 10), '#E8473F');
    n.add(new T.SphereGeometry(7, 12, 8), '#FF5A4E', { m: at(0, 606), shine: SELF, rim: 2.4 });
  });
  lights.push([x, 606, -600, 60, 0.8, 0.12, 0.1]);
}

function* railing(hang, r, season) {
  const n = new Mesh();
  const grain = (i) => [0, WOOD[1] + 6 + (i % 4) * 64, 160, 52];
  n.quad([-1200, -60, -26], [1200, -60, -26], [1200, 84, -26], [-1200, 84, -26], '#3B2A52', { light: 0.75 });
  for (let i = 0, x = -1160; x < 1160; x += 58, i++) n.box(x - 10, x + 10, -40, 84, -14, 8, '#C98A86', grain(i), [0.7, 0.45, 1]);
  n.box(-1200, 1200, 82, 101, -26, 26, '#E0A08A', [0, WOOD[1] + 70, 1024 * 2.4, 52], [0.8, 0.5, 1.1]);
  n.quad([-1200, 79, 26.5], [1200, 79, 26.5], [1200, 82, 26.5], [-1200, 82, 26.5], INK, { shine: SELF });
  yield;
  if (season) {
    // Schneewehen auf dem Geländer
    for (let x = -1100; x < 1100;) {
      const w = 60 + r() * 150;
      n.add(new T.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#EEF3FF', { m: at(x + w / 2, 99, 2, 0, 0, 0, [w / 2, 8 + r() * 7, 27]), rim: 2.6 });
      x += w + 50 + r() * 170;
    }
    yield;
  } else for (const x of [-815, -262, 262, 815]) yield* flowerBox(n, r, x);
  hang(-300, n);
  yield;
}

/** Blumenkasten am Geländer: viel Grün, kleine blasse Blüten – niedriger als jedes Ziel und nie so bunt. */
function* flowerBox(n, r, x) {
  n.box(x - 92, x + 92, 58, 100, 22, 58, '#9A6A78', [0, WOOD[1] + 6, 500, 52], [0.85, 0.5, 1]);
  n.quad([x - 95, 94, 59], [x + 95, 94, 59], [x + 95, 103, 59], [x - 95, 103, 59], '#B98390', { light: 0.95 });
  const leaf = new T.SphereGeometry(1, 8, 6);
  const bloom = new T.SphereGeometry(1, 7, 5);
  for (let i = 0; i < 15; i++) {
    const [px, s] = [x - 84 + i * 12 + (r() - 0.5) * 8, 13 + r() * 8];
    n.add(leaf, ['#3E7F72', '#2F6B66', '#4A8C78'][i % 3], { m: at(px, 104 + r() * 14, 34 + r() * 16, 0, 0, (r() - 0.5) * 1.4, [s * 0.75, s, s * 0.7]), rim: 2.2 });
  }
  yield;
  for (let i = 0; i < 11; i++) n.add(bloom, ['#D9A0B8', '#E6D3DE', '#B58FC6'][i % 3], { m: at(x - 78 + i * 15.6 + (r() - 0.5) * 9, 115 + r() * 14, 56 + r() * 6, 0, 0, 0, [6.5, 5.6, 5]), rim: 1.8 });
  yield;
}

function* bunting(hang, r) {
  const n = new Mesh();
  const wy = (t) => 948 - 4 * t * (1 - t) * 46;
  n.add(tube(Array.from({ length: 15 }, (_, i) => [-1000 + (i / 14) * 2000, wy(i / 14), 0]), 2.4, 60, 5), '#F3E6C8', { rim: 1.6 });
  for (let i = 0; i < 28; i++) {
    const t = (i + 0.5) / 28;
    n.within(at(-1000 + t * 2000, wy(t), 2, -0.12, (r() - 0.5) * 0.7, (r() - 0.5) * 0.12), () => n.cut([[-19, 0], [0, -43], [19, 0]], 0, 3, PARTY[i % 5], { rim: 3, edge: PARTY[i % 5], edgeLight: 0.7 }));
  }
  hang(-275, n, { casts: false });
  yield;
}

/** Lichterkette: echte Birnen, leuchten selbst. In der Saison bunt, sonst warmweiß. */
function* bulbs(hang, r, lights, season) {
  const n = new Mesh();
  const high = [66, 146, 66, 146, 66].map((y) => Y(y - 92));
  const bulb = lathe([[0.1, -15], [6, -13], [9.4, -6], [9, 1], [5, 8], [4, 9]], 12);
  const socket = new T.CylinderGeometry(5, 5, 9, 8);
  for (let s = 0; s < 4; s++) {
    const ax = -1000 + s * 500;
    const p = (t) => [ax + 500 * t, high[s] + (high[s + 1] - high[s]) * t - 4 * t * (1 - t) * 14, 0];
    n.add(tube(Array.from({ length: 7 }, (_, i) => p(i / 6)), 2, 18, 5), '#1B1630');
    for (let k = 0; k < 9; k++) {
      const [x, y] = p((k + 0.5) / 9);
      const f = season ? PARTY[[0, 1, 2, 4][k % 4]] : k % 2 ? '#FFE3A0' : '#FFC46B';
      n.add(bulb, f, { m: at(x, y - 14, 0, 0, 0, (r() - 0.5) * 0.3), shine: SELF, light: 1.05, rim: 2.8 });
      n.add(socket, '#2B2757', { m: at(x, y - 3) });
      const c = rgb(f);
      const k2 = season ? 0.55 : 0.4;
      lights.push([x, y - 16, -305, 78, c[0] * k2, c[1] * k2, c[2] * k2]);
    }
    yield;
  }
  hang(-325, n, { casts: false });
  yield;
}

/** Saison-Schild an Schnüren, hinter den Zielen (scene.js Z_TARGET), damit es keins verdeckt. */
function* sign(hang) {
  const n = new Mesh();
  const [w, h] = [196, 57];
  n.within(at(0, Y(76), 0, 0.04, 0, 0.025), () => {
    n.cut([[-w, -h], [w, -h], [w, h], [-w, h]], 0, 16, '#ffffff', { print: SIGN, rim: 4.5, light: 1.02 });
    for (const q of [-1, 1]) n.within(at(q * (w - 14), h - 2, 17.5, 0, 0, q * -0.55), () => n.quad([-40, -14, 0], [40, -14, 0], [40, 14, 0], [-40, 14, 0], '#F6CE5A'));
  });
  for (const q of [-1, 1]) n.quad([q * 150 - 1.6, Y(40), 4], [q * 150 + 1.6, Y(40), 4], [q * 150 + 1.6, 1000, 4], [q * 150 - 1.6, 1000, 4], '#F3E6C8');
  hang(-300, n);
  yield;
}

/** Theke: steht auf der Spielebene (ohne Umrechnung), Platte aus Brettern, vorn die Kante. */
function* counter(hang, r, lights, season) {
  const n = new Mesh();
  const [back, front] = [-112, 62];
  for (let i = 0; i < 3; i++) {
    const [z1, z0] = [front - (i * (front - back)) / 3, front - ((i + 1) * (front - back)) / 3];
    n.quad([-1100, 0, z1], [1100, 0, z1], [1100, 0, z0], [-1100, 0, z0], '#ffffff', { print: [i * 340, WOOD[1] + i * 64, 1024 * 1.6, 64], light: 1.5 });
  }
  n.quad([-1100, -10, front], [1100, -10, front], [1100, 0, front], [-1100, 0, front], '#ffffff', { print: [90, WOOD[1] + 200, 1024 * 1.6, 20], light: 1.05 });
  n.quad([-1100, -14, front + 0.5], [1100, -14, front + 0.5], [1100, -10, front + 0.5], [-1100, -10, front + 0.5], INK, { shine: SELF });
  n.quad([-1100, -90, front - 8], [1100, -90, front - 8], [1100, -10, front - 8], [-1100, -10, front - 8], '#B8765A', { print: [30, WOOD[1] + 130, 1024 * 1.6, 56], light: 0.55 });
  if (season) {
    for (let i = 0; i < 150; i++) { // liegendes Konfetti
      const [w, h] = [5 + r() * 3, 3 + r() * 2];
      n.within(at(-1000 + r() * 2000, 0.8 + r(), back + 6 + r() * (front - back - 14), 0, r() * 3.1, 0), () => n.quad([-w, 0, h], [w, 0, h], [w, 1.5 * r(), -h], [-w, 0, -h], PARTY[i % 5], { light: 1.35 }));
    }
  }
  yield;
  // Windlichter zwischen den Flaschen – niedrig, damit steigende Ballons frei bleiben
  for (const x of [-480, 480]) {
    n.within(at(x, 0, -34), () => candle(n));
    lights.push([x, 44, -10, 210, 0.62, 0.34, 0.1]);
  }
  yield;
  if (season) for (const [x0, f] of [[0, '#FF5FA2'], [-250, '#2ED3E6'], [235, '#FFD23F']]) streamer(n, x0, f);
  else for (const [x0, k] of [[-262, 1], [262, -1]]) herbPot(n, r, x0, k);
  hang(0, n);
  yield;
}

function candle(n) {
  n.add(lathe([[0.1, 0], [21, 0], [24, 4], [24, 40], [21, 45], [21, 48], [18.5, 48], [18.5, 42]], 22), (a, y) => (y > 42 ? '#FFF1C8' : y > 26 ? '#FFC765' : '#F08A3C'), { rim: 3.2, shine: SELF, light: 0.92 });
  n.add(lathe([[24.8, 14], [24.8, 25]], 22), '#E8473F');
  n.add(lathe([[0.1, 42], [4.5, 48], [5.5, 54], [3, 64], [0.1, 72]], 10), (a, y) => (y > 60 ? '#FFB43C' : '#FFF6D0'), { shine: SELF, rim: 2 });
}

/** Luftschlange auf der Theke. */
function streamer(n, x0, f) {
  const p = (i, z) => {
    const a = i * 0.5;
    const q = 11 + Math.sin(i * 0.2) * 2;
    return [x0 - 60 + i * 3 + Math.sin(a) * q, 10.5 - Math.cos(a) * q * 0.85, z + i * 0.4 - 60];
  };
  for (let i = 0; i < 40; i++) {
    n.quad(p(i, 9), p(i + 1, 9), p(i + 1, 0), p(i, 0), f, { light: 1.1 });
    n.quad(p(i + 1, 9), p(i, 9), p(i, 0), p(i + 1, 0), f, { light: 0.8 });
  }
}

/** Kräutertöpfchen, ganz hinten auf der Theke. */
function herbPot(n, r, x0, side) {
  n.within(at(x0 + side * 18, 0, -78), () => {
    n.add(lathe([[0.1, 0], [15, 0], [20, 26], [23, 26], [23, 34], [18, 34]], 18), '#C77B5B', { rim: 3 });
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4;
      n.add(new T.SphereGeometry(1, 8, 6), i % 2 ? '#4E9478' : '#3C7F70', { m: at(Math.cos(a) * 11, 40 + (i % 4) * 5, Math.sin(a) * 9, 0, 0, -Math.cos(a) * 0.7, [6.5, 11, 5]), rim: 2 });
    }
  });
}
