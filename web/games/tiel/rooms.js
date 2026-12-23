// Haubenalarm – die vier Arenen als Papp-Dioramen. Alles hier wird genau einmal beim Spielstart gemalt
// (Ebene .tiel-bg); im Spiel liegt es fertig da. Baukasten und Perspektive: diorama.js.
import { W, H, GROUND, ARENAS } from './logic.js';
import { drawBird } from './render.js';
import { seeded } from './seeded.js';
import { INK } from '../kit/bits.js';
import {
  DEPTH, DIM, EDGE_W, LIP, LIP_H, SHADE,
  at, boardFront, boardTop, box, corners, disc, face, floor, floorShadow, ink, lineShadow, logPerch, niche, onPlane, path, room, rope, rrect,
  scaleAt, shade, stroke, walkway, wallShadow,
} from './diorama.js';

const TAU = Math.PI * 2;
const PARTY = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'];
const THIN = { c: DIM.c, w: 2 };

/**
 * Kulisse malen. top = Höhe über dem Spielfeld (y < 0, SCENE_TOP in kit/bits.js): Wand, Decke und Himmel
 * reichen bis dorthin.
 */
export function paintArena(g, arenaId, { season = false, top = 0 } = {}) {
  g.lineJoin = 'round';
  if (arenaId === 'kitchen') paintKitchen(g, season, top);
  else if (arenaId === 'balcony') paintBalcony(g, season, top);
  else if (arenaId === 'aviary') paintAviary(g, season, top);
  else paintLivingRoom(g, season, top);
}

// ---- gemeinsame Bausteine -----------------------------------------------------------------------

/** Wimpelkette quer durch den Raum (Silvester), wirft Schatten auf die Wand. */
function garland(g, z, y, { sag = 46, n = 24, shadow = true } = {}) {
  const pos = (t) => {
    const half = (t * 2) % 1;
    return [t * W, y + 4 * half * (1 - half) * sag, z];
  };
  const line = Array.from({ length: 49 }, (_, i) => pos(Math.min(0.99999, i / 48)));
  const flags = Array.from({ length: n }, (_, i) => pos((i + 0.5) / n));
  const tri = ([x, fy]) => [[x - 14, fy, z], [x + 14, fy, z], [x, fy + 28, z]];
  if (shadow) {
    lineShadow(g, line, 3);
    for (const f of flags) wallShadow(g, tri(f));
  }
  stroke(g, line.map((p) => at(...p)), '#8f86ad', 3);
  flags.forEach((f, i) => face(g, tri(f), shade(PARTY[i % PARTY.length], -0.14), THIN));
}

function windowsLit(g, x, y, w, h, r, lit, c = '#e8bd62', size = 1) {
  g.fillStyle = c;
  for (let wy = y + 12; wy < y + h - 10; wy += 18 * size) for (let wx = x + 8; wx < x + w - 10; wx += 14 * size) if (r() < lit) g.fillRect(wx, wy, 6 * size, 8 * size);
}

/** Eine Reihe Papphäuser mit Schnittkante und Schatten nach rechts unten; gibt die Dächer zurück. */
function houses(g, x0, x1, base, r, { min, max, color, lit, minW = 46, maxW = 110, size = 1, shadow = 9 }) {
  const list = [];
  for (let x = x0; x < x1;) {
    const w = minW + r() * (maxW - minW);
    const h = min + r() * (max - min);
    list.push({ x, w: w + 1, y: base - h, h, roof: r() });
    x += w;
  }
  const shape = (b, d) => {
    g.beginPath();
    g.moveTo(b.x + d, base + d);
    if (b.roof < 0.28) { // Satteldach
      g.lineTo(b.x + d, b.y + 16 + d);
      g.lineTo(b.x + b.w / 2 + d, b.y - 8 + d);
      g.lineTo(b.x + b.w + d, b.y + 16 + d);
    } else if (b.roof < 0.5) { // Stufe
      g.lineTo(b.x + d, b.y + 14 + d);
      g.lineTo(b.x + b.w * 0.3 + d, b.y + 14 + d);
      g.lineTo(b.x + b.w * 0.3 + d, b.y + d);
      g.lineTo(b.x + b.w + d, b.y + d);
    } else {
      g.lineTo(b.x + d, b.y + d);
      g.lineTo(b.x + b.w + d, b.y + d);
    }
    g.lineTo(b.x + b.w + d, base + d);
    g.closePath();
  };
  if (shadow) for (const b of list) {
    shape(b, shadow);
    g.fillStyle = SHADE;
    g.fill();
  }
  list.forEach((b, i) => {
    shape(b, 0);
    ink(g, i % 2 ? color : shade(color, 0.05), { c: shade(color, 0.2), w: 2 * size });
    windowsLit(g, b.x, b.y + 14, b.w, b.h - 14, r, lit, undefined, size);
  });
  return list;
}

function stars(g, n, x, y, w, h, r) {
  g.fillStyle = '#f3ecff';
  for (let i = 0; i < n; i++) {
    g.globalAlpha = 0.3 + r() * 0.6;
    const s = r() < 0.15 ? 4 : 2.5;
    g.fillRect(x + r() * w, y + r() * h, s, s);
  }
  g.globalAlpha = 1;
}

/** Fenster als echte Öffnung: dahinter Himmel und Häuser, sichtbare Laibung, Rahmen davor. */
function windowHole(g, { x, y, w, h }, r, { frame, moon = false }) {
  const z = DEPTH + 90;
  const [x1, y1] = at(x, y, DEPTH);
  const [x2, y2] = at(x + w, y + h, DEPTH);
  g.save();
  g.beginPath();
  g.rect(x1, y1, x2 - x1, y2 - y1);
  g.clip();
  g.fillStyle = '#16255c';
  g.fillRect(x1, y1, x2 - x1, y2 - y1);
  onPlane(g, z, () => {
    stars(g, Math.round(w / 9), x - 20, y, w + 40, h * 0.6, r);
    if (moon) {
      disc(g, x + w - 92, y + 66, 30, 30, '#ffeeb8', null);
      disc(g, x + w - 79, y + 57, 26, 26, '#16255c', null);
    }
    houses(g, x - 30, x + w + 40, y + h + 40, r, { min: 90, max: 160, color: '#223066', lit: 0.1, minW: 40, maxW: 76, shadow: 0 });
    houses(g, x - 30, x + w + 40, y + h + 40, r, { min: 60, max: 120, color: '#0e1638', lit: 0.32, minW: 34, maxW: 70, shadow: 5 });
  });
  // Laibung
  const f = shade(frame, -0.25);
  face(g, [[x, y, DEPTH], [x + w, y, DEPTH], [x + w, y, z], [x, y, z]], shade(f, -0.35));
  face(g, [[x, y + h, DEPTH], [x + w, y + h, DEPTH], [x + w, y + h, z], [x, y + h, z]], shade(f, 0.12));
  face(g, [[x, y, DEPTH], [x, y, z], [x, y + h, z], [x, y + h, DEPTH]], shade(f, -0.3));
  face(g, [[x + w, y, DEPTH], [x + w, y, z], [x + w, y + h, z], [x + w, y + h, DEPTH]], f);
  g.restore();
}

/** Rahmen und Sprossen vor der Öffnung; bars = Sprossen als [x1, y1, x2, y2] (Raumkoordinaten). */
function windowFrame(g, { x, y, w, h }, frame, bars) {
  onPlane(g, DEPTH + 30, () => {
    for (const [a, b, c, d] of bars) {
      g.beginPath();
      g.rect(a, b, c - a, d - b);
      ink(g, shade(frame, -0.1), THIN);
    }
  });
  const F = 16;
  for (const [a, b, c, d] of [[x - F, y - F, x + w + F, y], [x - F, y, x, y + h], [x + w, y, x + w + F, y + h], [x - F, y + h, x + w + F, y + h + F]]) {
    box(g, { x1: a, y1: b, x2: c, y2: d, z1: DEPTH - 14, z2: DEPTH, color: frame });
  }
  box(g, { x1: x - 34, y1: y + h + F, x2: x + w + 34, y2: y + h + F + 14, z1: DEPTH - 46, z2: DEPTH, color: shade(frame, -0.12) });
}

/** Himmelsausschnitt eines Fensters im Bild samt Sprossen – das Feuerwerk (Silvester) bleibt genau darin. */
function windowView({ x, y, w, h }, bars) {
  const z = DEPTH + 90;
  const [x1, y1] = [Math.max(at(x, y, DEPTH)[0], at(x, y, z)[0]), Math.max(at(x, y, DEPTH)[1], at(x, y, z)[1])];
  const [x2, y2] = [Math.min(at(x + w, 0, DEPTH)[0], at(x + w, 0, z)[0]), at(0, y + h, DEPTH)[1]];
  const s = scaleAt(DEPTH + 30);
  return {
    x: x1, y: y1, w: x2 - x1, h: y2 - y1,
    bars: bars.map(([a, b, c, d]) => ({ x: at(a, b, DEPTH + 30)[0], y: at(a, b, DEPTH + 30)[1], w: (c - a) * s, h: (d - b) * s })),
  };
}

function frame(g, x, y, w, h, paint) {
  box(g, { x1: x, y1: y, x2: x + w, y2: y + h, z1: DEPTH - 18, z2: DEPTH, color: '#8f6a35' });
  onPlane(g, DEPTH - 18, () => {
    g.save();
    g.beginPath();
    g.rect(x + 14, y + 14, w - 28, h - 28);
    g.save();
    g.clip();
    paint(g);
    // Schatten des Rahmens auf dem Bild
    g.fillStyle = SHADE;
    g.fillRect(x + 14, y + 14, w - 28, 8);
    g.fillRect(x + 14, y + 22, 7, h - 36);
    g.restore();
    ink(g, null, THIN);
    g.restore();
  });
}

/** Wanduhr: fünf vor zwölf an Silvester, sonst zehn nach zehn. */
function clock(g, x, y, season) {
  const z = DEPTH - 26;
  const ring = Array.from({ length: 24 }, (_, i) => [x + Math.cos((i / 24) * TAU) * 72, y + Math.sin((i / 24) * TAU) * 72]);
  wallShadow(g, ring.map(([a, b]) => [a, b, z]));
  for (let zz = DEPTH; zz >= z; zz -= 6) onPlane(g, zz, () => disc(g, x, y, 72, 72, '#51331f', zz === DEPTH ? DIM : null));
  onPlane(g, z, () => {
    disc(g, x, y, 72, 72, '#80552f');
    disc(g, x, y, 57, 57, '#d9cdb2', THIN);
    g.save();
    g.beginPath();
    g.arc(x, y, 56, 0, TAU);
    g.arc(x + 6, y + 8, 57, 0, TAU, true);
    g.fillStyle = SHADE;
    g.fill('evenodd');
    g.restore();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      stroke(g, [[x + Math.cos(a) * 44, y + Math.sin(a) * 44], [x + Math.cos(a) * 51, y + Math.sin(a) * 51]], '#3b2a1a', i % 3 ? 2 : 4);
    }
    g.lineCap = 'round';
    const hand = (turn, len, w) => stroke(g, [[x, y], [x + Math.sin(turn * TAU) * len, y - Math.cos(turn * TAU) * len]], '#3b2a1a', w);
    hand(season ? 11.92 / 12 : 10.17 / 12, 28, 6);
    hand(season ? 55 / 60 : 10 / 60, 42, 4);
    g.lineCap = 'butt';
    disc(g, x, y, 5, 5, '#a8433c', null);
  });
}

/** Glas auf einem Regalbrett (Standfläche y, Tiefe z). */
function jar(g, x, y, w, h, z, fill, lid) {
  wallShadow(g, corners(x, y - h, x + w, y, z, z));
  onPlane(g, z, () => {
    rrect(g, x, y - h, w, h, 6, '#6d8794', THIN);
    rrect(g, x + 3, y - h * 0.66, w - 6, h * 0.66 - 3, 4, fill, null);
    g.fillStyle = 'rgba(8,5,22,0.22)';
    g.fillRect(x + w * 0.66, y - h * 0.66, w * 0.34 - 3, h * 0.66 - 3);
    rrect(g, x - 3, y - h - 9, w + 6, 12, 3, lid, THIN);
    g.fillStyle = 'rgba(255,244,220,0.4)';
    g.fillRect(x + 6, y - h + 8, 4, h - 18);
  });
}

function leaf(g, x, y, len, w, a, c, line = THIN) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(w, -len * 0.45, 0, -len);
  g.quadraticCurveTo(-w, -len * 0.45, 0, 0);
  ink(g, c, line);
  stroke(g, [[0, -len * 0.12], [0, -len * 0.8]], shade(c, -0.3), 1.5);
  g.restore();
}

function plantPot(g, x, y, w, h, z, color, leaves, { len = 44, spread = 0.38, n = 3, shadow = true } = {}) {
  if (shadow) wallShadow(g, corners(x, y - h - len * 0.6, x + w, y, z, z));
  onPlane(g, z, () => {
    for (let i = -n; i <= n; i++) leaf(g, x + w / 2 + i * w * 0.07, y - h + 6, len * (1 - Math.abs(i) * 0.07), len * 0.2, i * spread, i % 2 ? leaves : shade(leaves, -0.18));
    path(g, [[x + 3, y - h], [x + w - 3, y - h], [x + w * 0.84, y], [x + w * 0.16, y]]);
    ink(g, color, THIN);
    path(g, [[x + w * 0.62, y - h], [x + w - 3, y - h], [x + w * 0.84, y], [x + w * 0.6, y]]);
    ink(g, shade(color, -0.25), null);
    rrect(g, x - 2, y - h - 7, w + 4, 13, 3, shade(color, 0.1), THIN);
  });
}

// ---- Wohnzimmer ---------------------------------------------------------------------------------

const ROOM_WIN = { x: 746, y: 62, w: 428, h: 226 };
const ROOM_BARS = [[955, 62, 965, 288], [746, 160, 1174, 169]];
/** Fensterscheibe im Bild (WindowFireworks). */
export const ROOM_WINDOW = windowView(ROOM_WIN, ROOM_BARS);
/** Sofa: Hinter der Lehne taucht der neugierige Gast auf (scenes.js, roomFx). */
const SOFA = { x1: 735, x2: 1185, back: 678, z: 236 };
export const SOFA_EDGE = { x: at(960, 0, SOFA.z)[0], y: at(960, SOFA.back, SOFA.z)[1] - 1.5, half: (SOFA.x2 - SOFA.x1) / 2 * scaleAt(SOFA.z) - 14 };

function paintLivingRoom(g, season, top) {
  const r = seeded(4242);
  const [left, right, mid] = ARENAS.room.perches;
  const wall = '#2a2350';
  room(g, top, {
    back: wall, left: '#1c1739', right: '#352c62', ceiling: '#15112b',
    wall: () => {
      // Tapete
      g.fillStyle = '#302858';
      for (let x = 24; x < W; x += 96) g.fillRect(x, -300, 40, 1100);
      g.fillStyle = '#3b3268';
      for (let y = -90, k = 0; y < 600; y += 74, k++) for (let x = (k % 2 ? 44 : 92); x < W; x += 96) {
        path(g, [[x, y - 7], [x + 5, y], [x, y + 7], [x - 5, y]]);
        g.fill();
      }
      // Täfelung
      g.fillStyle = '#231c42';
      g.fillRect(-60, 610, W + 120, 200);
      for (let x = 20; x < W; x += 188) rrect(g, x, 640, 168, 116, 4, '#282049', THIN);
    },
  });
  box(g, { x1: 0, y1: 600, x2: W, y2: 612, z1: DEPTH - 12, z2: DEPTH, color: '#3a2f61' });
  box(g, { x1: 0, y1: 770, x2: W, y2: 790, z1: DEPTH - 12, z2: DEPTH, color: '#3a2f61' });

  // Boden: Dielen laufen in die Tiefe, runder Teppich
  floor(g, '#4b3140', (z1, z2) => {
    for (let x = -620, i = 0; x < W + 600; x += 84, i++) {
      if (i % 3 === 1) face(g, [[x, GROUND, z1], [x + 84, GROUND, z1], [x + 84, GROUND, z2], [x, GROUND, z2]], '#523746', null);
      face(g, [[x, GROUND, z1], [x, GROUND, z2]], null, { c: '#37222f', w: 3 });
      const z = z1 + r() * (z2 - z1);
      face(g, [[x, GROUND, z], [x + 84, GROUND, z]], null, { c: '#37222f', w: 2 });
    }
    const [cx, cy] = at(960, GROUND, 40);
    disc(g, cx + 6, cy + 7, 520, 60, SHADE, null);
    disc(g, cx, cy, 520, 60, '#2f5a66');
    disc(g, cx, cy, 480, 53, null, { c: '#7fa39a', w: 5 });
    disc(g, cx, cy, 400, 43, '#274b58', THIN);
  });

  // Fenster, Vorhänge an der Stange
  windowHole(g, ROOM_WIN, r, { frame: '#80522f', moon: true });
  windowFrame(g, ROOM_WIN, '#80522f', ROOM_BARS);
  curtains(g);

  // Bild und Uhr
  frame(g, 292, 118, 216, 176, () => {
    g.fillStyle = '#b9a56f';
    g.fillRect(292, 118, 216, 176);
    disc(g, 400, 300, 104, 40, '#8f7d50', null);
    drawBird(g, { x: 402, y: 284, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: 1, eat: 0, walk: 0, flap: 0 }, '#c2495f', 1, { scale: 1, shadow: false });
  });
  clock(g, 1470, 196, season);

  bookcase(g, 300, 640, 640, r);
  sofa(g);
  sideboard(g, 1290, 1590);
  floorPlant(g, 1688, 96);

  if (season) {
    garland(g, 90, 6);
    streamers(g, r);
  }
  toyRing(g, 584, 330, 70);

  // Leiter zur linken Stange
  ladder(g, 150, 250, left.y);

  for (const p of [left, right, mid]) {
    for (const x of [p.x1 + 30, p.x2 - 30]) rope(g, x, -top - 10, p.y);
    logPerch(g, p.x1, p.x2, p.y, r);
    for (const x of [p.x1 + 30, p.x2 - 30]) rrect(g, x - 6, p.y + LIP_H, 12, 22, 4, '#C3A76E', { c: INK, w: 2.5 });
  }
  hangingBell(g, (mid.x1 + mid.x2) / 2, mid.y + 24 + EDGE_W);

  walkway(g, '#A06C3C');
  foodBowl(g, 1780, GROUND + 38);
}

function curtains(g) {
  const z = DEPTH - 40;
  const rod = '#8f7035';
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 620 : 1160;
    const x1 = x0 + 140;
    wallShadow(g, corners(x0, 24, x1, 356, z, z));
    onPlane(g, z, () => {
      const inner = side < 0 ? 1 : -1;
      const c = '#7d2747';
      // oben gerafft, unten breiter, vier Falten
      for (let i = 0; i < 4; i++) {
        const a = side < 0 ? i : 3 - i;
        const u = x0 + 8 + (a * 124) / 4;
        const d = x0 + (a * 140) / 4;
        g.beginPath();
        g.moveTo(u, 24);
        g.lineTo(u + 31, 24);
        g.quadraticCurveTo(u + 31 - inner * 16, 210, d + 36, 354);
        g.quadraticCurveTo(d + 18, 364, d, 354);
        g.quadraticCurveTo(u - inner * 16, 210, u, 24);
        ink(g, a % 2 ? c : shade(c, a === 0 ? 0.1 : -0.2), THIN);
      }
    });
  }
  wallShadow(g, corners(590, 8, 1330, 20, z, z));
  onPlane(g, z - 6, () => {
    rrect(g, 594, 10, 732, 13, 6, rod, DIM);
    disc(g, 592, 16, 13, 13, shade(rod, 0.15));
    disc(g, 1328, 16, 13, 13, shade(rod, -0.15));
  });
}

function bookcase(g, x1, x2, y1, r) {
  const c = '#4d3344';
  const z1 = 140;
  floorShadow(g, x1, x2, z1, DEPTH);
  box(g, { x1, y1, x2, y2: GROUND, z1, z2: DEPTH, color: c });
  const mid = (y1 + GROUND) / 2 + 2;
  const cols = ['#7a4250', '#3f6572', '#806b43', '#574a7c', '#4c6a4d', '#83593f'];
  for (const [a, b] of [[y1 + 12, mid - 5], [mid + 5, GROUND - 12]]) {
    for (let k = 0; k < 2; k++) {
      const n1 = x1 + 12 + k * ((x2 - x1 - 12) / 2);
      const n2 = n1 + (x2 - x1 - 36) / 2;
      niche(g, { x1: n1, y1: a, x2: n2, y2: b, z1, z2: DEPTH - 6, color: c });
      onPlane(g, z1 + 34, () => {
        let x = n1 + 10;
        const stop = n2 - (k ? 46 : 14);
        while (x < stop - 14) {
          const w = 9 + r() * 10;
          const h = (b - a) * (0.55 + r() * 0.28);
          const lean = r() < 0.12 ? 5 : 0;
          path(g, [[x + lean, b - h], [x + w + lean, b - h], [x + w, b], [x, b]]);
          ink(g, cols[Math.floor(r() * cols.length)], THIN);
          x += w + lean + 1;
        }
      });
    }
  }
}

function sofa(g) {
  const { x1, x2, back, z } = SOFA;
  const c = '#5b3158';
  floorShadow(g, x1, x2, 90, DEPTH, 60);
  box(g, { x1, y1: back, x2, y2: GROUND - 14, z1: 190, z2: z, color: c, top: shade(c, 0.06) });
  // Kissen lehnen an der Rückwand
  for (const [cx, a, col] of [[830, -0.16, '#3f6a72'], [1096, 0.14, '#8c6a3c']]) {
    onPlane(g, 160, () => {
      g.save();
      g.translate(cx, 706);
      g.rotate(a);
      rrect(g, -38, -30, 76, 62, 14, col, THIN);
      stroke(g, [[-24, -16], [24, 18]], shade(col, -0.25), 2);
      stroke(g, [[24, -16], [-24, 18]], shade(col, -0.25), 2);
      g.restore();
    });
  }
  box(g, { x1: x1 + 30, y1: 736, x2: x2 - 30, y2: GROUND - 14, z1: 100, z2: 190, color: shade(c, -0.12), top: shade(c, 0.04), shadow: false });
  face(g, [[960, 736, 190], [960, 736, 100], [960, GROUND - 14, 100]], null, THIN);
  for (const [a, b] of [[x1 - 26, x1 + 34], [x2 - 34, x2 + 26]]) {
    box(g, { x1: a, y1: 708, x2: b, y2: GROUND - 14, z1: 92, z2: z, color: shade(c, -0.05), top: shade(c, 0.08), shadow: false });
    for (const fx of [a + 8, b - 20]) box(g, { x1: fx, y1: GROUND - 14, x2: fx + 12, y2: GROUND, z1: 96, z2: 108, color: '#3a2430', shadow: false });
  }
}

function sideboard(g, x1, x2) {
  const c = '#59402f';
  const y1 = 708;
  floorShadow(g, x1, x2, 130, DEPTH);
  for (const x of [x1 + 14, x2 - 28]) box(g, { x1: x, y1: 768, x2: x + 14, y2: GROUND, z1: 136, z2: 150, color: '#36261f', shadow: false });
  box(g, { x1, y1, x2, y2: 770, z1: 130, z2: DEPTH, color: c });
  for (let i = 0; i < 2; i++) {
    const a = x1 + 12 + i * ((x2 - x1 - 12) / 2);
    onPlane(g, 130, () => {
      rrect(g, a, y1 + 10, (x2 - x1 - 36) / 2, 42, 4, shade(c, 0.08), THIN);
      disc(g, i ? a + 14 : a + (x2 - x1) / 2 - 32, y1 + 31, 4.5, 4.5, '#a58a55', THIN);
    });
  }
  // Radio
  const rx = x1 + 60;
  box(g, { x1: rx, y1: y1 - 48, x2: rx + 116, y2: y1, z1: 170, z2: 220, color: '#7a4a3e' });
  onPlane(g, 170, () => {
    disc(g, rx + 30, y1 - 24, 17, 17, '#4b2d2a', THIN);
    disc(g, rx + 30, y1 - 24, 8, 8, '#6d443b', THIN);
    rrect(g, rx + 58, y1 - 40, 46, 15, 3, '#b39d69', THIN);
    for (let i = 0; i < 3; i++) disc(g, rx + 65 + i * 16, y1 - 13, 4.5, 4.5, '#b39d69', THIN);
  });
  // Stapel Schallplatten daneben
  for (let i = 0; i < 4; i++) box(g, { x1: x2 - 92 + (i % 2) * 4, y1: y1 - 10 - i * 9, x2: x2 - 18 + (i % 2) * 4, y2: y1 - 1 - i * 9, z1: 165, z2: 235, color: ['#3f6572', '#7a4250', '#806b43', '#574a7c'][i], shadow: i === 3 });
}

function floorPlant(g, x, z) {
  floorShadow(g, x - 44, x + 44, z - 20, z + 40);
  wallShadow(g, corners(x - 60, 650, x + 60, 760, z, z));
  onPlane(g, z, () => {
    for (const i of [-3, 3, -2, 2, -1, 1, 0]) leaf(g, x, GROUND - 64, 112 - Math.abs(i) * 4, 25, i * 0.4, i % 2 ? '#2c5a49' : '#386b56');
    path(g, [[x - 46, GROUND - 70], [x + 46, GROUND - 70], [x + 34, GROUND], [x - 34, GROUND]]);
    ink(g, '#8f5040');
    path(g, [[x + 14, GROUND - 70], [x + 46, GROUND - 70], [x + 34, GROUND], [x + 10, GROUND]]);
    ink(g, '#6d3a32', null);
    rrect(g, x - 52, GROUND - 82, 104, 18, 4, '#a5644c');
  });
}

/** Spielzeugring mit Perlen – hängt hinten und sieht bewusst nicht nach Sitzstange aus. */
function toyRing(g, x, y, z) {
  rope(g, x, -100, y - 46, { z });
  const ring = Array.from({ length: 25 }, (_, i) => [x + Math.cos((i / 24) * TAU) * 44, y + Math.sin((i / 24) * TAU) * 44, z]);
  lineShadow(g, ring, 11);
  onPlane(g, z, () => {
    disc(g, x, y, 44, 44, null, { c: DIM.c, w: 15 });
    disc(g, x, y, 44, 44, null, { c: '#6f4c70', w: 9 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3;
      disc(g, x + Math.cos(a) * 44, y + Math.sin(a) * 44, 10, 10, ['#8c6a3c', '#3f6a72', '#7d2747'][i % 3], THIN);
    }
  });
}

function ladder(g, x, z, yTop) {
  const foot = (dx, zz) => [x + dx, GROUND, zz];
  // lehnt von hinten schräg an die Stange
  const a = [foot(-28, 60), [x + 70 - 28, yTop + 24, 4]];
  const b = [foot(28, 60), [x + 70 + 28, yTop + 24, 4]];
  const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
  lineShadow(g, a, 8);
  lineShadow(g, b, 8);
  const bar = (p, q, w) => {
    stroke(g, [at(...p), at(...q)], DIM.c, w + 6);
    stroke(g, [at(...p), at(...q)], '#7a5638', w);
  };
  for (let i = 1; i < 8; i++) bar(mix(a[0], a[1], i / 8), mix(b[0], b[1], i / 8), 7);
  bar(a[0], a[1], 9);
  bar(b[0], b[1], 9);
}

function hangingBell(g, x, y) {
  stroke(g, [[x, y], [x, y + 10]], INK, 5);
  g.beginPath();
  g.moveTo(x - 6, y + 8);
  g.quadraticCurveTo(x - 20, y + 16, x - 22, y + 40);
  g.lineTo(x + 22, y + 40);
  g.quadraticCurveTo(x + 20, y + 16, x + 6, y + 8);
  g.closePath();
  ink(g, '#c69a36', { c: INK, w: 4 });
  g.beginPath();
  g.moveTo(x + 6, y + 10);
  g.quadraticCurveTo(x + 18, y + 18, x + 19, y + 38);
  g.lineTo(x + 8, y + 38);
  g.closePath();
  ink(g, '#98711f', null);
  disc(g, x, y + 44, 6, 6, '#7a5208', { c: INK, w: 3 });
}

function foodBowl(g, x, y) {
  disc(g, x + 14, y + 27, 74, 12, SHADE, null);
  path(g, [[x - 68, y - 4], [x + 68, y - 4], [x + 50, y + 28], [x - 50, y + 28]]);
  ink(g, '#38779c', { c: INK, w: 4 });
  path(g, [[x + 24, y], [x + 64, y], [x + 48, y + 26], [x + 20, y + 26]]);
  ink(g, '#2a5b7c', null);
  disc(g, x, y - 5, 68, 13, '#5fa3c4', { c: INK, w: 4 });
  disc(g, x, y - 3, 55, 8, '#5a3c1c', THIN);
  const r = seeded(77);
  for (let i = 0; i < 34; i++) disc(g, x - 46 + r() * 92, y - 6 + r() * 5, 4, 2, r() < 0.5 ? '#c9b683' : '#2b2118', null, r() * 3);
}

/** Luftschlangen und Konfetti auf dem Boden (Silvester). */
function streamers(g, r) {
  for (const [x, z, c] of [[300, -118, PARTY[0]], [1180, -122, PARTY[2]], [1556, 62, PARTY[1]], [620, 74, PARTY[4]]]) {
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const [px, py] = at(x + i * 4, GROUND, z);
      const a = i * 0.8;
      const q = [px + Math.cos(a) * 12, py + Math.sin(a) * 7 - 4];
      if (i) g.lineTo(...q);
      else g.moveTo(...q);
    }
    ink(g, null, { c: DIM.c, w: 8 });
    ink(g, null, { c: shade(c, -0.2), w: 4 });
  }
  for (let i = 0; i < 90; i++) {
    const z = -110 + r() * 330;
    if (z > -72 && z < 8) continue; // da liegt die Lauffläche
    const [x, y] = at(r() * W, GROUND, z);
    const w = 5 + r() * 6;
    path(g, [[x, y], [x + w, y - 2], [x + w + 2, y + 3], [x + 2, y + 5]]);
    ink(g, shade(PARTY[i % 5], -0.18), null);
  }
}

// ---- Küche --------------------------------------------------------------------------------------

function paintKitchen(g, season, top) {
  const r = seeded(9031);
  const [table, bowl, counter, shelfL, shelfM, shelfR] = ARENAS.kitchen.perches;
  const wall = '#1c3744';
  room(g, top, {
    back: wall, left: '#12242f', right: '#264857', ceiling: '#0e1b25',
    wall: () => {
      g.fillStyle = '#1f3d4b';
      for (let x = 0; x < W; x += 120) g.fillRect(x, -300, 60, 1100);
      // Fliesenspiegel
      g.fillStyle = '#132833';
      g.fillRect(-60, 420, W + 120, 400);
      for (let y = 424, k = 0; y < 800; y += 42, k++) for (let x = (k % 2 ? -60 : -18); x < W + 60; x += 84) rrect(g, x, y, 80, 38, 3, r() < 0.14 ? '#2f6070' : r() < 0.5 ? '#285364' : '#254d5d', null);
      g.fillStyle = '#35606f';
      g.fillRect(-60, 412, W + 120, 10);
    },
  });
  floor(g, '#2b2433', (z1, z2) => {
    const step = 96;
    let k = 0;
    for (let z = z2; z > z1 - step; z -= step, k++) for (let x = -624 + (k % 2 ? step : 0); x < W + 600; x += step * 2) face(g, [[x, GROUND, z - step], [x + step, GROUND, z - step], [x + step, GROUND, z], [x, GROUND, z]], '#8d8589', null);
    g.fillStyle = 'rgba(20,12,36,0.3)';
    g.fillRect(0, 600, W, 300);
  });
  box(g, { x1: 0, y1: 772, x2: W, y2: 790, z1: DEPTH - 12, z2: DEPTH, color: '#3b5a66' });

  // Fenster mit kurzer Karo-Gardine
  const win = { x: 526, y: 78, w: 260, h: 196 };
  const bars = [[651, 78, 661, 274]];
  windowHole(g, win, r, { frame: '#9b927f' });
  windowFrame(g, win, '#9b927f', bars);
  const z = DEPTH - 30;
  wallShadow(g, corners(512, 58, 800, 122, z, z));
  onPlane(g, z, () => {
    for (let i = 0; i < 12; i++) {
      const x = 512 + i * 24;
      g.beginPath();
      scallop(g, x, 60, 24, 50);
      ink(g, i % 2 ? '#b8ac9c' : '#983043', THIN);
      g.fillStyle = 'rgba(14,10,30,0.2)';
      g.fillRect(x, 80 + (i % 2) * 4, 24, 16);
    }
    rrect(g, 500, 52, 312, 11, 5, '#6b5137', THIN);
  });

  clock(g, 1000, 178, season);
  upperCabinets(g);
  kitchenRail(g);
  stove(g);

  // Hängelampe über dem Tisch
  const lz = 90;
  lineShadow(g, [[330, -top, lz], [330, 150, lz]], 5);
  wallShadow(g, [[284, 196, lz], [376, 196, lz], [348, 138, lz], [312, 138, lz]]);
  onPlane(g, lz, () => {
    stroke(g, [[330, -400], [330, 140]], '#0d0a18', 5);
    g.beginPath();
    g.moveTo(278, 200);
    g.quadraticCurveTo(286, 134, 330, 132);
    g.quadraticCurveTo(374, 134, 382, 200);
    g.closePath();
    ink(g, '#a8482f');
    g.beginPath();
    g.moveTo(346, 136);
    g.quadraticCurveTo(376, 142, 380, 198);
    g.lineTo(352, 198);
    g.quadraticCurveTo(354, 150, 346, 136);
    ink(g, '#7d3324', null);
    disc(g, 330, 200, 52, 9, '#e9c67c');
    disc(g, 330, 203, 15, 9, '#fff0bd', THIN);
  });

  if (season) garland(g, 60, -30, { sag: 40 });

  // Regale: Bretter von der Wand bis zur Spielebene, Gläser stehen hinten
  const wood = '#6d4a30';
  for (const s of [shelfL, shelfM, shelfR]) {
    for (const x of [s.x1 + 46, s.x2 - 60]) bracket(g, x, s.y + 26);
    boardTop(g, s, { color: wood });
  }
  jar(g, shelfL.x1 + 40, shelfL.y, 52, 74, 150, '#b39a5f', '#8f3b3b');
  jar(g, shelfL.x1 + 104, shelfL.y, 40, 56, 130, '#96602f', '#3f6a94');
  jar(g, shelfL.x1 + 252, shelfL.y, 46, 64, 160, '#7c8a55', '#a07a34');
  jar(g, shelfM.x1 + 34, shelfM.y, 46, 62, 140, '#b9b7a6', '#a07a34');
  plantPot(g, shelfM.x2 - 98, shelfM.y, 62, 42, 140, '#99502f', '#427a47');
  jar(g, shelfR.x2 - 74, shelfR.y, 46, 76, 140, '#6b412a', '#8f3b3b');
  jar(g, shelfR.x2 - 128, shelfR.y, 38, 52, 120, '#b39a5f', '#427a47');
  for (const s of [shelfL, shelfM, shelfR]) boardFront(g, s.x1, s.x2, s.y);

  sinkCounter(g, counter);
  tableWithCloth(g, table, bowl);
  walkway(g, '#A87B4B');
}

function bracket(g, x, y) {
  const c = '#4c3a4a';
  face(g, [[x + 7, y, 40], [x + 7, y, DEPTH], [x + 7, y + 74, DEPTH]], c);
  face(g, [[x, y, DEPTH - 6], [x + 14, y, DEPTH - 6], [x + 14, y + 80, DEPTH - 6], [x, y + 80, DEPTH - 6]], shade(c, 0.1));
}

/** Stoffbahn mit rundem Saum. */
function scallop(g, x, y, w, h) {
  g.moveTo(x, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h);
  g.arc(x + w / 2, y + h, w / 2, 0, Math.PI);
  g.closePath();
}

function upperCabinets(g) {
  const c = '#5f4836';
  for (const i of [1, 0]) {
    const x = 1218 + i * 168;
    box(g, { x1: x, y1: 74, x2: x + 162, y2: 292, z1: 150, z2: DEPTH, color: c });
    onPlane(g, 150, () => {
      rrect(g, x + 14, 88, 134, 190, 5, shade(c, 0.1), THIN);
      rrect(g, x + 26, 100, 110, 166, 4, shade(c, -0.08), THIN);
      rrect(g, i ? x + 17 : x + 137, 236, 8, 28, 3, '#ab9a72', THIN);
    });
  }
}

/** Leiste mit Kellen an der Wand. */
function kitchenRail(g) {
  const z = DEPTH - 16;
  lineShadow(g, [[1200, 446, z], [1420, 446, z]], 6);
  const tools = [[1224, 0], [1272, 1], [1320, 2], [1368, 0]];
  for (const [x, k] of tools) {
    lineShadow(g, [[x, 448, z], [x, 530, z]], 7);
    onPlane(g, z, () => {
      stroke(g, [[x, 446], [x, 512]], DIM.c, 11);
      stroke(g, [[x, 446], [x, 512]], '#84623f', 6);
      if (k === 0) disc(g, x, 522, 14, 18, '#84623f', THIN);
      else if (k === 1) rrect(g, x - 13, 504, 26, 36, 4, '#7b8590', THIN);
      else {
        disc(g, x, 524, 15, 20, null, { c: '#7b8590', w: 3 });
        disc(g, x, 524, 7, 20, null, { c: '#7b8590', w: 3 });
      }
    });
  }
  onPlane(g, z, () => rrect(g, 1196, 441, 228, 9, 4, '#7b8590', THIN));
}

function stove(g) {
  const c = '#6f7480';
  const [x1, x2, y1, z1] = [858, 1142, 632, 120];
  floorShadow(g, x1, x2, z1, DEPTH);
  box(g, { x1, y1, x2, y2: GROUND - 8, z1, z2: DEPTH, color: c, top: '#3a3d49' });
  onPlane(g, z1, () => {
    g.fillStyle = shade(c, -0.3);
    g.fillRect(x1 + 2, y1 + 2, x2 - x1 - 4, 28);
    for (let i = 0; i < 5; i++) {
      disc(g, x1 + 38 + i * 52, y1 + 16, 9, 9, '#2c2d38', THIN);
      stroke(g, [[x1 + 38 + i * 52, y1 + 16], [x1 + 38 + i * 52 + (i % 2 ? 5 : 0), y1 + 9]], '#b9bcc4', 2);
    }
    rrect(g, x1 + 26, y1 + 42, x2 - x1 - 52, 9, 4, '#a4a8b1', THIN);
    rrect(g, x1 + 26, y1 + 62, x2 - x1 - 52, 74, 9, '#24222c');
    rrect(g, x1 + 38, y1 + 72, x2 - x1 - 76, 54, 6, '#7a4a2c', THIN);
    // Blech mit Brezeln im Ofen
    stroke(g, [[x1 + 40, y1 + 110], [x2 - 40, y1 + 110]], '#2a1b1a', 4);
    for (let i = 0; i < 4; i++) disc(g, x1 + 72 + i * 47, y1 + 100, 16, 9, '#b57b3c', THIN);
    path(g, [[x1 + 60, y1 + 72], [x1 + 92, y1 + 72], [x1 + 66, y1 + 126], [x1 + 38, y1 + 126]]);
    ink(g, 'rgba(255,244,220,0.1)', null);
  });
  // Töpfe
  for (const [x, w, h, col] of [[892, 96, 50, '#8c3d3a'], [1022, 78, 36, '#3f6a72']]) {
    wallShadow(g, corners(x, y1 - h, x + w, y1, 170, 230));
    onPlane(g, 190, () => {
      rrect(g, x - 14, y1 - h + 12, w + 28, 9, 4, shade(col, -0.35), THIN);
      rrect(g, x, y1 - h, w, h, 7, col);
      g.fillStyle = shade(col, -0.28);
      g.fillRect(x + w * 0.68, y1 - h + 8, w * 0.3 - 2, h - 12);
      disc(g, x + w / 2, y1 - h, w / 2 + 3, 8, shade(col, 0.12));
      disc(g, x + w / 2, y1 - h - 9, 7, 6, '#20202a', THIN);
    });
  }
}

function sinkCounter(g, counter) {
  const d = ARENAS.kitchen.drips[0];
  const c = '#5f4836';
  floorShadow(g, counter.x1 + 20, counter.x2, 40, DEPTH, 50);
  box(g, { x1: counter.x1 + 16, y1: counter.y + 20, x2: counter.x2 - 6, y2: GROUND - 14, z1: 36, z2: DEPTH, color: c });
  box(g, { x1: counter.x1 + 26, y1: GROUND - 14, x2: counter.x2 - 16, y2: GROUND, z1: 60, z2: DEPTH, color: '#2c2028', shadow: false });
  onPlane(g, 36, () => {
    const n = 4;
    const w = (counter.x2 - counter.x1 - 22 - 12) / n;
    for (let i = 0; i < n; i++) {
      const x = counter.x1 + 26 + i * w;
      rrect(g, x, counter.y + 44, w - 12, 164, 5, shade(c, 0.1), THIN);
      rrect(g, x + 12, counter.y + 56, w - 36, 140, 4, shade(c, -0.08), THIN);
      rrect(g, i % 2 ? x + 6 : x + w - 26, counter.y + 70, 8, 26, 3, '#ab9a72', THIN);
    }
  });
  boardTop(g, counter, { color: '#8a857f' });
  // Spülbecken in der Platte
  const [sx1, sx2] = [d.x - 92, d.x + 48];
  const basin = [[sx1, counter.y, 40], [sx2, counter.y, 40], [sx2, counter.y, 200], [sx1, counter.y, 200]];
  face(g, basin, '#343a48');
  g.save();
  path(g, basin.map((p) => at(...p)));
  g.clip();
  face(g, [[sx1, counter.y, 200], [sx2, counter.y, 200], [sx2, counter.y + 26, 200], [sx1, counter.y + 26, 200]], '#59616f', THIN);
  g.restore();
  // Abtropfgestell mit Tellern hinten rechts
  onPlane(g, 190, () => {
    for (let i = 0; i < 5; i++) disc(g, 1650 + i * 24, counter.y - 28, 10, 28, i % 2 ? '#8b98a3' : '#a59c90', THIN);
    rrect(g, 1630, counter.y - 14, 136, 14, 3, '#59616f', THIN);
  });
  // Wasserhahn: die Tülle endet genau dort, wo der Tropfen entsteht
  const hx = d.x + 70;
  const tap = (w, col, dx = 0) => {
    g.beginPath();
    g.moveTo(hx + dx, counter.y - 6);
    g.lineTo(hx + dx, d.y - 50);
    g.quadraticCurveTo(hx + dx, d.y - 96, d.x + 32, d.y - 96 + dx);
    g.quadraticCurveTo(d.x + dx, d.y - 96, d.x + dx, d.y - 46);
    g.lineTo(d.x + dx, d.y - 3);
    g.strokeStyle = col;
    g.lineWidth = w;
    g.stroke();
  };
  wallShadow(g, corners(hx - 8, d.y - 90, hx + 8, counter.y, 0, 0));
  tap(24, INK);
  tap(16, '#96a1ae');
  tap(4, '#d9e2ea', -3);
  rrect(g, d.x - 11, d.y - 14, 22, 12, 3, '#6d7885', { c: INK, w: 3 });
  rrect(g, hx + 8, d.y - 24, 36, 11, 5, '#c0504a', { c: INK, w: 3 });
  rrect(g, hx - 24, counter.y - 20, 48, 14, 4, '#6d7885', { c: INK, w: 3 });
  boardFront(g, counter.x1, counter.x2, counter.y, { color: '#A8A29A' });
}

function tableWithCloth(g, table, bowl) {
  const back = 200;
  const leg = '#573a29';
  floorShadow(g, table.x1 + 60, table.x2 - 20, 30, back, 40);
  for (const z of [back - 24, 14]) for (const x of [table.x1 + 34, table.x2 - 58]) box(g, { x1: x, y1: table.y + 20, x2: x + 24, y2: GROUND, z1: z, z2: z + 20, color: z > 100 ? shade(leg, -0.3) : leg, shadow: z > 100 });
  boardTop(g, table, { z: back, color: '#5d3b28' });
  // Karodecke: liegt auf der Platte und hängt vorn über
  const [c1, c2] = [table.x1 + 70, table.x2 - 70];
  const n = 14;
  const w = (c2 - c1) / n;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) face(g, [[c1 + i * w, table.y, k * 42 + 8], [c1 + (i + 1) * w, table.y, k * 42 + 8], [c1 + (i + 1) * w, table.y, k * 42 + 50], [c1 + i * w, table.y, k * 42 + 50]], (i + k) % 2 ? '#b0a494' : '#8a2c3d', null);
  face(g, [[c1, table.y, 8], [c2, table.y, 8], [c2, table.y, 176], [c1, table.y, 176]], null, THIN);
  for (let i = 0; i < n; i++) {
    const x = c1 + i * w;
    g.beginPath();
    scallop(g, x, table.y + 26, w, 34);
    ink(g, i % 2 ? '#8a2c3d' : '#b0a494', THIN);
    g.fillStyle = 'rgba(14,10,30,0.28)';
    g.fillRect(x, table.y + 28, w, 12);
  }
  boardFront(g, table.x1, table.x2, table.y);

  // Obstschale: Landekante ist ihr Rand, das Obst liegt dahinter
  const bx = (bowl.x1 + bowl.x2) / 2;
  disc(g, ...at(bx + 26, table.y, 36), 92, 10, SHADE, null);
  onPlane(g, 60, () => {
    for (const [fx, fy, fr, c] of [[-48, 2, 21, '#9c3434'], [48, 2, 21, '#b87a30'], [-18, -5, 23, '#5f8f3c'], [18, -4, 23, '#9c3434']]) {
      disc(g, bx + fx, bowl.y + fy, fr, fr, c);
      disc(g, bx + fx - fr * 0.35, bowl.y + fy - fr * 0.4, fr * 0.25, fr * 0.2, 'rgba(255,244,220,0.45)', null);
      stroke(g, [[bx + fx, bowl.y + fy - fr + 3], [bx + fx + 4, bowl.y + fy - fr - 6]], '#3b2a1a', 4);
    }
  });
  g.beginPath();
  g.moveTo(bowl.x1 + 6, bowl.y + 12);
  g.lineTo(bowl.x2 - 6, bowl.y + 12);
  g.quadraticCurveTo(bowl.x2 - 14, table.y - 12, bx + 34, table.y - 10);
  g.lineTo(bx - 34, table.y - 10);
  g.quadraticCurveTo(bowl.x1 + 14, table.y - 12, bowl.x1 + 6, bowl.y + 12);
  ink(g, '#3b7196', { c: INK, w: EDGE_W });
  g.beginPath();
  g.moveTo(bx + 30, bowl.y + 18);
  g.lineTo(bowl.x2 - 9, bowl.y + 18);
  g.quadraticCurveTo(bowl.x2 - 18, table.y - 14, bx + 30, table.y - 13);
  ink(g, '#2b5574', null);
  rrect(g, bx - 38, table.y - 12, 76, 10, 3, '#2b5574', { c: INK, w: 4 });
  boardFront(g, bowl.x1, bowl.x2, bowl.y, { th: 18, color: '#5C9BC0' });
}

// ---- Balkon -------------------------------------------------------------------------------------

/** Himmel für das Feuerwerk im Silvester-Modus; solid(x, y) = hier steht etwas davor (Häuser, Regale, Vogelhaus). */
export const BALCONY_SKY = { x: 134, y: 60, w: W - 268, h: 380, solid: () => false };

function paintBalcony(g, season, top) {
  const r = seeded(5150);
  const [boxL, boxR, line, shelfL, shelfR, house] = ARENAS.balcony.perches;
  // Himmel aus gerissenen Papierlagen
  g.fillStyle = '#0b1030';
  g.fillRect(0, -top, W, H + top);
  const layer = (y, c, amp, k) => {
    const shape = (d) => {
      g.beginPath();
      g.moveTo(0, 760);
      for (let x = 0; x <= W; x += 40) g.lineTo(x, y + d + Math.sin(x / 190 + k) * amp + Math.sin(x / 71 + k * 3) * amp * 0.35);
      g.lineTo(W, 760);
      g.closePath();
    };
    shape(-7);
    g.fillStyle = 'rgba(6,5,24,0.45)';
    g.fill();
    shape(0);
    ink(g, c, { c: shade(c, 0.12), w: 2 });
  };
  layer(150, '#111944', 22, 0.4);
  layer(290, '#1a2457', 26, 2.1);
  layer(420, '#29306b', 20, 4.4);
  stars(g, 130, 130, 60, 1660, 330, r);
  // Mond aus Papier
  disc(g, 1398, 176, 60, 60, 'rgba(6,5,24,0.4)', null);
  disc(g, 1388, 164, 60, 60, '#f1dfa6', { c: '#8d8055', w: 3 });
  for (const [x, y, q] of [[-18, -12, 13], [20, 16, 10], [8, -30, 7], [-22, 24, 6]]) disc(g, 1388 + x, 164 + y, q, q * 0.9, '#d2bd80', null);

  // Stadt in drei Lagen
  const far = houses(g, 60, 1880, 720, r, { min: 170, max: 300, color: '#27306a', lit: 0.07, minW: 60, maxW: 130 });
  const tower = 1214;
  for (const [d, c] of [[9, SHADE], [0, '#27306a']]) {
    path(g, [[tower - 5 + d, 330 + d], [tower + 5 + d, 330 + d], [tower + 15 + d, 720], [tower - 15 + d, 720]]);
    ink(g, c, d ? null : { c: '#4a5188', w: 2 });
    disc(g, tower + d, 392 + d, 28, 24, c, d ? null : { c: '#4a5188', w: 2 });
  }
  stroke(g, [[tower, 330], [tower, 296]], '#4a5188', 4);
  disc(g, tower, 294, 5, 5, '#c94a58', null);
  const mid = houses(g, 60, 1880, 740, r, { min: 130, max: 230, color: '#182050', lit: 0.16, minW: 56, maxW: 118 });
  houses(g, 60, 1880, 760, r, { min: 60, max: 150, color: '#0e1435', lit: 0.3, minW: 60, maxW: 120 });
  const blocks = [
    ...far.map((b) => [b.x, b.y - 8, b.w]), ...mid.map((b) => [b.x, b.y - 8, b.w]), [tower - 30, 366, 60],
  ];

  // Boden: Dielen
  floor(g, '#4b3340', (z1, z2) => {
    for (let x = -620, i = 0; x < W + 600; x += 92, i++) {
      if (i % 2) face(g, [[x, GROUND, z1], [x + 92, GROUND, z1], [x + 92, GROUND, z2], [x, GROUND, z2]], '#533946', null);
      face(g, [[x, GROUND, z1], [x, GROUND, z2]], null, { c: '#33212e', w: 4 });
    }
  });
  railing(g);

  // Nische: Hauswände links und rechts, oben die Platte vom Balkon darüber
  const y0 = -top;
  for (const [x, c] of [[0, '#33263f'], [W, '#4a3854']]) {
    face(g, [[x, y0, 0], [x, y0, DEPTH], [x, GROUND, DEPTH], [x, GROUND, 0]], c);
    for (let i = 0; i < 26; i++) { // Ziegel
      const y = y0 + 20 + i * 34;
      const z = (i % 3) * 70 + 20;
      face(g, [[x, y, z], [x, y, z + 60], [x, y + 24, z + 60], [x, y + 24, z]], shade(c, i % 2 ? 0.07 : -0.14), null);
    }
    const [ex] = at(x, 0, DEPTH);
    stroke(g, [[ex, -top], [ex, 704]], shade(c, 0.22), 4);
  }
  face(g, [[0, y0, 0], [W, y0, 0], [W, y0, DEPTH], [0, y0, DEPTH]], '#1d1530');

  // Vogelhaus: Dachbrett ist die Landefläche
  const hx = (house.x1 + house.x2) / 2;
  for (const x of [house.x1 + 18, house.x2 - 18]) for (const z of [100, 6]) rope(g, x, 30, house.y, { z, shadow: false });
  boardTop(g, house, { z: 110, color: '#5b3f2b', shadow: false });
  box(g, { x1: hx - 72, y1: house.y + 26, x2: hx + 72, y2: house.y + 128, z1: 14, z2: 104, color: '#8f6b43', shadow: false });
  onPlane(g, 14, () => {
    g.fillStyle = SHADE;
    g.fillRect(hx - 70, house.y + 28, 140, 14);
    for (let i = 1; i < 4; i++) stroke(g, [[hx - 70, house.y + 26 + i * 26], [hx + 70, house.y + 26 + i * 26]], '#6f5232', 2);
    disc(g, hx, house.y + 72, 24, 24, '#1a1018');
    disc(g, hx + 3, house.y + 75, 20, 20, '#2b1a20', null);
    rrect(g, hx - 5, house.y + 104, 10, 14, 4, '#5b3f2b', THIN);
  });
  boardFront(g, house.x1, house.x2, house.y);

  // Kräuterbretter hängen an Seilen
  for (const s of [shelfL, shelfR]) {
    for (const x of [s.x1 + 22, s.x2 - 22]) rope(g, x, -top, s.y, { z: 110, shadow: false });
    boardTop(g, s, { z: 120, color: '#5b3f2b', shadow: false });
    plantPot(g, s.x1 + 42, s.y, 58, 42, 70, '#94502f', '#437a45', { shadow: false });
    plantPot(g, s.x2 - 108, s.y, 60, 38, 70, '#7f4538', '#54874a', { n: 2, spread: 0.5, len: 38, shadow: false });
    for (const x of [s.x1 + 22, s.x2 - 22]) rope(g, x, -top, s.y, { shadow: false });
    boardFront(g, s.x1, s.x2, s.y);
  }

  awning(g, top);
  lightChain(g, season);
  const lamps = season ? [[716, 60], [1204, 60]] : [];
  lampions(g, lamps, 40);

  // Pfosten der Wäscheleine – die Leine selbst federt und wird live gezeichnet (scenes.js)
  for (const px of [line.x1 - 18, line.x2 + 18]) {
    floorShadow(g, px - 8, px + 8, 0, 10, 60);
    box(g, { x1: px - 9, y1: line.y - 34, x2: px + 9, y2: GROUND, z1: 0, z2: 16, color: '#625c74', shadow: false, line: { c: INK, w: 3 } });
    disc(g, px, line.y - 38, 13, 13, '#7d7690', { c: INK, w: 3 });
  }

  for (const [c, w] of [[INK, 12], [LIP, 5]]) {
    stroke(g, [[line.x1 - 18, line.y - 28], [line.x1, line.y + 2], [line.x1 + 2, line.y + 2]], c, w);
    stroke(g, [[line.x2 + 18, line.y - 28], [line.x2, line.y + 2], [line.x2 - 2, line.y + 2]], c, w);
  }

  // Blumenkästen auf Gestellen
  for (const b of [boxL, boxR]) planter(g, b, r);
  walkway(g, '#A06C3C');

  // Sprühfunken nur dort, wo wirklich Himmel ist
  const tops = new Float32Array(W + 1).fill(720);
  const put = (x, y, w) => {
    for (let i = Math.max(0, Math.floor(x)); i <= Math.min(W, x + w); i++) tops[i] = Math.min(tops[i], y);
  };
  for (const b of blocks) put(...b);
  const holes = [];
  for (const s of [shelfL, shelfR]) holes.push([s.x1 - 8, s.y - 100, s.x2 + 8, s.y + 34]);
  holes.push([house.x1 - 8, house.y - 24, house.x2 + 8, house.y + 34], [hx - 78, house.y, hx + 78, house.y + 132]);
  for (const [x, y] of lamps) holes.push([x - 40, y, x + 40, y + 116]);
  BALCONY_SKY.solid = (x, y) => !(y < tops[Math.max(0, Math.min(W, Math.round(x)))]) || y < 62 || holes.some((h) => x > h[0] && x < h[2] && y > h[1] && y < h[3]);
}

function railing(g) {
  const z = DEPTH - 10;
  const c = '#2a2142';
  onPlane(g, z, () => {
    for (let x = -20; x < W + 20; x += 52) {
      g.beginPath();
      g.rect(x, 640, 12, 150);
      ink(g, c, THIN);
      g.fillStyle = shade(c, 0.12);
      g.fillRect(x + 2, 641, 3, 148);
    }
  });
  box(g, { x1: -20, y1: 762, x2: W + 20, y2: 772, z1: z - 8, z2: z + 8, color: c, shadow: false });
  box(g, { x1: -20, y1: 622, x2: W + 20, y2: 640, z1: z - 14, z2: z + 14, color: '#332950', shadow: false, top: '#3a3059' });
}

function awning(g, top) {
  // schräge Bahnen von der Hauswand (oben hinten) bis zur Vorderkante, dann der Volant
  g.fillStyle = '#1d1530';
  g.fillRect(0, -top, W, top);
  const n = 24;
  const w = W / n;
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? '#a79c90' : '#8f2b3e';
    path(g, [[i * w * 0.92 + W * 0.04, -top + 18], [(i + 1) * w * 0.92 + W * 0.04, -top + 18], [(i + 1) * w, 0], [i * w, 0]]);
    ink(g, shade(c, -0.3), THIN);
  }
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? '#a79c90' : '#8f2b3e';
    const x = i * w;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + w, 0);
    g.lineTo(x + w, 34);
    g.quadraticCurveTo(x + w / 2, 66, x, 34);
    g.closePath();
    ink(g, c, DIM);
  }
  box(g, { x1: 0, y1: -8, x2: W, y2: 5, z1: 0, z2: 1, color: '#5a4a63', shadow: false });
}

function lightChain(g, season) {
  const z = 30;
  const pos = (t) => {
    const f = (t * 6) % 1;
    return at(60 + t * 1800, 74 + 4 * f * (1 - f) * 24, z);
  };
  stroke(g, Array.from({ length: 73 }, (_, i) => pos(Math.min(0.9999, i / 72))), '#0c081a', 3);
  const bulbs = season ? PARTY : ['#e8bd62'];
  for (let i = 0; i < 36; i++) {
    const [x, y] = pos((i + 0.5) / 36);
    g.fillStyle = '#0c081a';
    g.fillRect(x - 3, y - 2, 6, 6);
    disc(g, x, y + 11, 6, 8, bulbs[i % bulbs.length], THIN);
  }
}

/** Papierlaternen (Silvester). */
function lampions(g, list, z, len = 46) {
  list.forEach(([x, y], i) => {
    const c = shade(PARTY[(i * 2) % PARTY.length], -0.2);
    onPlane(g, z, () => {
      stroke(g, [[x, y - 40], [x, y + len]], '#0c081a', 3);
      const cy = y + len + 34;
      disc(g, x, cy, 36, 32, c);
      g.save();
      g.beginPath();
      g.ellipse(x, cy, 35, 31, 0, 0, TAU);
      g.clip();
      g.fillStyle = shade(c, -0.25);
      g.fillRect(x + 14, cy - 34, 30, 70);
      for (let k = -2; k <= 2; k++) stroke(g, [[x - 36, cy + k * 12], [x + 36, cy + k * 12]], shade(c, -0.3), 2);
      g.restore();
      rrect(g, x - 13, cy - 38, 26, 8, 2, '#4a3854', THIN);
      rrect(g, x - 13, cy + 29, 26, 8, 2, '#4a3854', THIN);
    });
  });
}

function planter(g, b, r) {
  const back = 110;
  const c = '#9A4F30';
  for (const z of [back - 20, 12]) for (const x of [b.x1 + 26, b.x2 - 44]) box(g, { x1: x, y1: b.y + 50, x2: x + 18, y2: GROUND, z1: z, z2: z + 14, color: z > 50 ? '#33253a' : '#4a3648', shadow: false });
  floorShadow(g, b.x1 + 20, b.x2 - 20, 20, back, 40);
  face(g, [[b.x1, b.y, 0], [b.x2, b.y, 0], [b.x2, b.y, back], [b.x1, b.y, back]], shade(c, -0.1), { c: INK, w: 3 });
  face(g, [[b.x1 + 14, b.y, 14], [b.x2 - 14, b.y, 14], [b.x2 - 14, b.y, back - 12], [b.x1 + 14, b.y, back - 12]], '#2f1f22', THIN);
  const flowers = ['#b5506a', '#c29a3c', '#b9ad9c', '#8a66b0'];
  for (const z of [84, 48]) onPlane(g, z, () => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const x = b.x1 + 34 + ((i + (z > 60 ? 0.5 : 0)) / n) * (b.x2 - b.x1 - 60) + r() * 8;
      const h = 22 + r() * 14;
      leaf(g, x - 3, b.y + 2, 24, 7, -0.7, '#3c6b3d');
      leaf(g, x + 3, b.y + 2, 24, 7, 0.7, '#325d38');
      stroke(g, [[x, b.y + 2], [x, b.y - h]], '#325d38', 4);
      const fc = flowers[(i + (z > 60 ? 2 : 0)) % 4];
      for (let k = 0; k < 5; k++) disc(g, x + Math.cos((k / 5) * TAU) * 7, b.y - h + Math.sin((k / 5) * TAU) * 7, 6, 6, fc, THIN);
      disc(g, x, b.y - h, 4.5, 4.5, '#d9b04a', null);
    }
  });
  g.fillStyle = INK;
  g.fillRect(b.x1 + 4, b.y + 24, b.x2 - b.x1 - 8, 38);
  g.fillStyle = c;
  g.fillRect(b.x1 + 9, b.y + 24, b.x2 - b.x1 - 18, 33);
  g.fillStyle = shade(c, -0.3);
  g.fillRect(b.x1 + 9, b.y + 24, b.x2 - b.x1 - 18, 9);
  boardFront(g, b.x1, b.x2, b.y, { color: '#C26B42' });
}

// ---- Voliere ------------------------------------------------------------------------------------

function paintAviary(g, season, top) {
  const r = seeded(7711);
  const { perches, swings } = ARENAS.aviary;
  // Abendhimmel in Papierbahnen (Silvester: tiefe Nacht mit Sternen und Mond)
  const sky = season ? ['#10123a', '#191a4a', '#252358', '#353064'] : ['#33264f', '#4b305c', '#653c62', '#814d62'];
  g.fillStyle = sky[0];
  g.fillRect(0, -top, W, H + top);
  for (let i = 1; i < 4; i++) {
    const y = 20 + i * 130;
    const wave = (d) => {
      g.beginPath();
      g.moveTo(0, 760);
      for (let x = 0; x <= W; x += 40) g.lineTo(x, y + d + Math.sin(x / 230 + i * 1.9) * 24);
      g.lineTo(W, 760);
      g.closePath();
    };
    wave(-7);
    g.fillStyle = 'rgba(8,5,22,0.28)';
    g.fill();
    wave(0);
    ink(g, sky[i], { c: shade(sky[i], 0.14), w: 2 });
  }
  if (season) stars(g, 110, 140, 0, 1640, 360, r);
  disc(g, 968, season ? 206 : 438, 74, 74, 'rgba(8,5,22,0.3)', null);
  disc(g, 960, season ? 196 : 428, 74, 74, season ? '#eadba6' : '#c98a5c', { c: season ? '#8d8055' : '#8a5648', w: 3 });
  if (season) for (const [x, y, q] of [[-22, -14, 15], [24, 18, 11], [10, -36, 8]]) disc(g, 960 + x, 196 + y, q, q, '#cdb982', null);

  // Hügel und Bäume in drei Lagen
  hedge(g, r, 560, '#2c3550', 130, 74);
  hedge(g, r, 628, '#22304a', 110, 66);
  hedge(g, r, 690, '#182639', 90, 54);

  // Boden aus Sand, hinten Gras
  floor(g, '#6b5344', (z1, z2) => {
    for (let i = 0; i < 420; i++) {
      const [x, y] = at(-300 + r() * 2500, GROUND, z1 + r() * (z2 - z1));
      disc(g, x, y, 3 + r() * 4, 1.6, r() < 0.5 ? '#574236' : '#7d6350', null);
    }
    for (const [x, z, a, b] of [[420, 90, 230, 30], [1500, 90, 230, 30]]) disc(g, ...at(x, GROUND, z), a, b, '#3a4a37', null);
  });
  mesh(g, top);
  if (season) garland(g, 150, 30, { shadow: false });

  // Kletterbäume
  for (const [x, dir] of [[445, 1], [1475, -1]]) {
    const frontLeaves = crown(g, x, r);
    trunk(g, x, r);
    for (const p of perches) if ((p.x2 < 960) === (dir > 0)) limb(g, p, x);
    frontLeaves(); // vorderste Lage vor Stamm und Trägern
  }
  for (const [x, y, c] of [[262, 118, '#7d5a80'], [1660, 118, '#4f7480']]) toyBeads(g, x, y, c, top);
  if (season) lampions(g, [[760, 52], [1160, 52]], 70, 20);

  // Rahmen vorn: Pfosten und Querbalken (trägt die Schaukel)
  const beam = '#553a30';
  if (top > 0) box(g, { x1: 0, y1: -top, x2: W, y2: 24 - top, z1: 0, z2: 30, color: beam, shadow: false });
  box(g, { x1: 0, y1: 0, x2: W, y2: 24, z1: 0, z2: 40, color: beam, shadow: false });
  for (const x of [0, W - 28]) box(g, { x1: x, y1: -top, x2: x + 28, y2: GROUND, z1: 0, z2: 40, color: shade(beam, x ? 0.08 : -0.1), shadow: false });
  const sw = swings[0];
  rrect(g, sw.px - 62, sw.py - 26, 124, 30, 8, '#8a6040', { c: INK, w: 4 });
  g.fillStyle = shade('#8a6040', -0.3);
  g.fillRect(sw.px - 58, sw.py - 5, 116, 7);

  // Stangen als Äste, Blätter nur hinter den Enden
  for (const p of perches) {
    for (const [ex, s] of [[p.x1, -1], [p.x2, 1]]) for (let k = 0; k < 3; k++) leaf(g, ex - s * 6, p.y + 14, 44 - k * 5, 13, s * (0.75 + k * 0.55), k % 2 ? '#3d7048' : '#2f5c3c');
    logPerch(g, p.x1, p.x2, p.y, r, { shadow: false });
  }

  walkway(g, '#A06C3C');
  bathBowl(g, 1130, GROUND + 44);
  // Grasbüschel vor der Leiste
  for (const x of [90, 330, 690, 1390, 1800]) for (let i = -3; i <= 3; i++) leaf(g, x + i * 6, STAGE_FRONT, 26 - Math.abs(i) * 3, 5, i * 0.22, i % 2 ? '#4a6b3c' : '#3d5b36');
}
const STAGE_FRONT = 858;

/** Heckenlage aus Papierkreisen: Schatten, Fläche, helle Schnittkante. */
function hedge(g, r, y, c, h, size) {
  const blobs = [];
  for (let x = -40; x < W + 60; x += size * 1.15) blobs.push([x, y - r() * h, size * (0.8 + r() * 0.45)]);
  const shape = (d) => {
    g.beginPath();
    for (const [bx, by, q] of blobs) {
      g.moveTo(bx + q + d, by + d);
      g.arc(bx + d, by + d, q, 0, TAU);
      g.rect(bx - q + d, by + d, q * 2, 800 - by);
    }
  };
  shape(-6);
  g.fillStyle = 'rgba(8,5,22,0.3)';
  g.fill();
  shape(0);
  g.strokeStyle = shade(c, 0.16);
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = c;
  g.fill();
}

/** Volierengitter: Rückwand, Seiten und Dach laufen in die Tiefe. */
function mesh(g, top) {
  const c = 'rgba(196,204,226,0.17)';
  const y0 = -top;
  g.lineWidth = 2;
  g.strokeStyle = c;
  g.beginPath();
  const seg = (a, b) => {
    g.moveTo(...at(...a));
    g.lineTo(...at(...b));
  };
  for (let x = 48; x < W; x += 48) {
    seg([x, y0, DEPTH], [x, GROUND, DEPTH]);
    seg([x, y0, 0], [x, y0, DEPTH]);
  }
  for (let y = y0 + 48; y < GROUND; y += 48) {
    seg([0, y, DEPTH], [W, y, DEPTH]);
    for (const x of [0, W]) seg([x, y, 0], [x, y, DEPTH]);
  }
  for (let z = 44; z < DEPTH; z += 44) for (const x of [0, W]) seg([x, y0, z], [x, GROUND, z]);
  g.stroke();
  const beam = '#3a2830';
  box(g, { x1: 0, y1: y0, x2: W, y2: y0 + 22, z1: DEPTH, z2: DEPTH + 10, color: beam, shadow: false });
  box(g, { x1: 0, y1: GROUND - 22, x2: W, y2: GROUND, z1: DEPTH, z2: DEPTH + 10, color: beam, shadow: false });
  for (const x of [0, W / 3, (W / 3) * 2, W - 22]) box(g, { x1: x, y1: y0, x2: x + 22, y2: GROUND, z1: DEPTH, z2: DEPTH + 10, color: beam, shadow: false });
}

const TREE_Z = 70;
function trunk(g, x, r) {
  floorShadow(g, x - 40, x + 40, TREE_Z - 10, TREE_Z + 30, 90);
  const c = '#4f3630';
  onPlane(g, TREE_Z, () => {
    g.beginPath();
    g.moveTo(x - 66, GROUND + 6);
    g.quadraticCurveTo(x - 26, 730, x - 24, 480);
    g.lineTo(x - 17, 190);
    g.lineTo(x + 17, 190);
    g.lineTo(x + 24, 480);
    g.quadraticCurveTo(x + 26, 730, x + 66, GROUND + 6);
    g.quadraticCurveTo(x + 34, GROUND - 2, x + 22, GROUND + 10);
    g.quadraticCurveTo(x, GROUND - 2, x - 24, GROUND + 10);
    g.quadraticCurveTo(x - 36, GROUND - 2, x - 66, GROUND + 6);
    g.closePath();
    ink(g, c);
    g.save();
    g.clip();
    g.beginPath();
    g.moveTo(x + 6, 180);
    g.quadraticCurveTo(x + 10, 640, x + 20, GROUND);
    g.lineTo(x + 80, GROUND);
    g.lineTo(x + 40, 180);
    g.fillStyle = shade(c, -0.34);
    g.fill();
    for (let y = 230; y < 760; y += 44 + r() * 30) {
      g.beginPath();
      g.moveTo(x - 14 + r() * 8, y);
      g.quadraticCurveTo(x + 2, y + 14, x - 6 + r() * 10, y + 32);
      ink(g, null, { c: shade(c, -0.5), w: 3 });
    }
    g.restore();
    disc(g, x - 2, 640, 12, 17, '#241722', THIN);
  });
}

/** Träger vom Stamm zur Stange: dunkel, hinter der Stange – kein Landeplatz. */
function limb(g, p, x) {
  const inside = x > p.x1 && x < p.x2;
  const ex = inside ? x : Math.abs(p.x1 - x) < Math.abs(p.x2 - x) ? p.x1 + 34 : p.x2 - 34;
  if (inside) return;
  const [ax, ay] = at(x, p.y + 78, TREE_Z);
  for (const [w, c, cap] of [[21, DIM.c, 'butt'], [15, '#432d2a', 'round']]) {
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo((ax + ex) / 2, p.y + 58, ex, p.y + 16);
    g.strokeStyle = c;
    g.lineWidth = w;
    g.lineCap = cap;
    g.stroke();
  }
  g.lineCap = 'butt';
}

/** Baumkrone: zwei Lagen Blattwerk sofort (hinter dem Stamm), die vorderste liefert der Rückgabewert. */
function crown(g, x, r) {
  const layers = [['#1b3a35', 200, 0, 9], ['#23493c', 168, 14, 8], ['#2c5843', 128, 34, 7]].map(([c, spread, dy, n], k) => {
    const blobs = Array.from({ length: n }, (_, i) => {
      const t = (i / (n - 1)) * 2 - 1;
      return [x + t * spread, 176 + dy - (1 - t * t) * 84 + r() * 20, 44 + r() * 16];
    });
    return () => onPlane(g, TREE_Z + 60 - k * 30, () => {
      const shape = (d) => {
        g.beginPath();
        for (const [bx, by, q] of blobs) {
          g.moveTo(bx + q + d, by + d);
          g.arc(bx + d, by + d, q, 0, TAU);
        }
        g.moveTo(x + spread + d, 172 + dy + d);
        g.ellipse(x + d, 172 + dy + d, spread, 40, 0, 0, TAU);
      };
      shape(9);
      g.fillStyle = SHADE;
      g.fill();
      shape(0);
      g.strokeStyle = DIM.c;
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = c;
      g.fill();
      for (let i = 0; i < 14; i++) {
        const [bx, by] = blobs[i % n];
        leaf(g, bx + (r() - 0.5) * 50, by + 12 + r() * 30, 24, 8, (r() - 0.5) * 2, shade(c, 0.1), null);
      }
    });
  });
  layers[0]();
  layers[1]();
  return layers[2];
}

function toyBeads(g, x, y, c, top) {
  rope(g, x, -top, y, { z: 40, shadow: false });
  onPlane(g, 40, () => {
    [[14, c], [18, '#8c6a3c'], [14, shade(c, 0.15)]].reduce((py, [q, col]) => {
      disc(g, x, py + q, q, q, col);
      return py + q * 2 - 2;
    }, y);
  });
}

function bathBowl(g, x, y) {
  disc(g, x + 12, y + 14, 104, 14, SHADE, null);
  disc(g, x, y + 7, 98, 17, '#565a72', { c: INK, w: 4 });
  disc(g, x, y, 98, 17, '#8f93a8', { c: INK, w: 4 });
  disc(g, x, y + 1, 78, 11, '#4d92b8', THIN);
  disc(g, x - 22, y - 2, 26, 3.5, 'rgba(255,244,220,0.5)', null);
}
