// Haubenalarm – Baukasten für die Papp-Dioramen der Arenen: echte Zentralperspektive, aber nur flache
// Papierfarben, Tintenkonturen und harte Schatten. Gezeichnet wird einmal beim Spielstart (rooms.js).
//
// Koordinaten: x/y wie in der Spiellogik, z = Tiefe hinter der Spielebene. Bei z = 0 bildet die Kamera
// jeden Punkt auf sich selbst ab – darum liegen alle Landekanten ohne Umrechnung auf den Logik-Koordinaten.
// Rückwand: z = DEPTH; z < 0 liegt vor den Vögeln (vorderer Boden).
import { W, GROUND } from './logic.js';
import { INK } from '../kit/bits.js';

/** Fluchtpunkt (Kamera etwas erhöht: Man sieht auf alle Flächen herab, auf denen man landen kann). */
export const EYE = { x: 960, y: 170 };
export const DEPTH = 260;
const FOCUS = 1600;
/** Licht von links oben: So weit wandert ein Schatten je Einheit Tiefe nach rechts und unten. */
const LIGHT = { x: 0.2, y: 0.24 };

/** Kräftige Kontur + helle Oberkante = hier kann man landen. */
export const LIP = '#FFE7B8';
export const LIP_H = 9;
export const EDGE_W = 5;
/** Deko tritt zurück: dünne, halb durchsichtige Tinte. */
export const DIM = { c: 'rgba(14, 10, 30, 0.62)', w: 3 };
export const SHADE = 'rgba(8, 5, 22, 0.34)';

export const scaleAt = (z) => FOCUS / (FOCUS + z);
/** Raumpunkt → Bildpunkt */
export function at(x, y, z = 0) {
  const s = scaleAt(z);
  return [EYE.x + (x - EYE.x) * s, EYE.y + (y - EYE.y) * s];
}

/** Ebene parallel zur Spielebene in der Tiefe z: darin mit gewöhnlichen x/y-Koordinaten zeichnen. */
export function onPlane(g, z, paint) {
  const s = scaleAt(z);
  g.save();
  g.translate(EYE.x * (1 - s), EYE.y * (1 - s));
  g.scale(s, s);
  paint(g);
  g.restore();
}

/** Farbe aufhellen (k > 0, Richtung Papierweiß) bzw. abdunkeln (k < 0, Richtung Tinte). */
export function shade(hex, k) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const to = k > 0 ? [255, 244, 220] : [14, 10, 32];
  const a = Math.abs(k);
  return `#${v.map((c, i) => Math.round(c + (to[i] - c) * a).toString(16).padStart(2, '0')).join('')}`;
}

/** Aktuellen Pfad füllen und umranden. */
export function ink(g, fill, line = DIM) {
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (line) {
    g.strokeStyle = line.c;
    g.lineWidth = line.w;
    g.lineJoin = 'round';
    g.stroke();
  }
}

export function path(g, pts, close = true) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
}

/** Vieleck im Raum ([x, y, z] je Ecke). */
export function face(g, pts, fill, line = DIM) {
  path(g, pts.map((p) => at(...p)));
  ink(g, fill, line);
}

export function disc(g, x, y, rx, ry, fill, line = DIM, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ink(g, fill, line);
}

export function rrect(g, x, y, w, h, r, fill, line = DIM) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  ink(g, fill, line);
}

export function stroke(g, pts, c, w) {
  path(g, pts, false);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}

// ---- Schatten -----------------------------------------------------------------------------------

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/** Rückwand als Ausschnitt (Schatten fallen nie auf Boden, Decke oder Seitenwände). */
function clipWall(g) {
  const [x1, y1] = at(0, -200, DEPTH);
  const [x2, y2] = at(W, GROUND, DEPTH);
  g.beginPath();
  g.rect(x1, y1, x2 - x1, y2 - y1);
  g.clip();
}

const onWall = ([x, y, z]) => at(x + LIGHT.x * (DEPTH - z), y + LIGHT.y * (DEPTH - z), DEPTH);

/** Harter Schlagschatten eines (konvexen) Körpers auf der Rückwand. */
export function wallShadow(g, pts, c = SHADE) {
  g.save();
  clipWall(g);
  path(g, hull(pts.map(onWall)));
  g.fillStyle = c;
  g.fill();
  g.restore();
}

/** Schatten eines Seils, einer Stange … auf der Rückwand. */
export function lineShadow(g, pts, w = 5, c = SHADE) {
  g.save();
  clipWall(g);
  stroke(g, pts.map(onWall), c, w);
  g.restore();
}

export const corners = (x1, y1, x2, y2, z1, z2) => [z1, z2].flatMap((z) => [[x1, y1, z], [x2, y1, z], [x2, y2, z], [x1, y2, z]]);

/** Schatten eines Möbels auf dem Boden (nach rechts hinten). */
export function floorShadow(g, x1, x2, z1, z2, reach = 70) {
  const z = Math.min(DEPTH, z2 + reach * 0.4);
  face(g, [[x1, GROUND, z1], [x2, GROUND, z1], [x2 + reach, GROUND, z], [x1 + reach, GROUND, z]], SHADE, null);
}

// ---- Körper -------------------------------------------------------------------------------------

/**
 * Quader aus Pappe: sichtbare Seiten nach Kamera und Licht (oben hell, links heller, rechts dunkler).
 * Zeichnet Seiten, Ober- oder Unterseite, dann die Vorderseite.
 */
export function box(g, { x1, y1, x2, y2, z1, z2, color, line = DIM, shadow = true, top = shade(color, 0.14), front = color }) {
  if (shadow) wallShadow(g, corners(x1, y1, x2, y2, z1, z2));
  if (y1 > EYE.y) face(g, [[x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2]], top, line);
  else if (y2 < EYE.y) face(g, [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]], shade(color, -0.5), line);
  if (x2 < EYE.x) face(g, [[x2, y1, z1], [x2, y1, z2], [x2, y2, z2], [x2, y2, z1]], shade(color, -0.42), line);
  else if (x1 > EYE.x) face(g, [[x1, y1, z1], [x1, y1, z2], [x1, y2, z2], [x1, y2, z1]], shade(color, 0.08), line);
  face(g, [[x1, y1, z1], [x2, y1, z1], [x2, y2, z1], [x1, y2, z1]], front, line);
}

/** Fach (Vertiefung) in einer Vorderseite: dunkler Rücken, sichtbare Innenseiten. */
export function niche(g, { x1, y1, x2, y2, z1, z2, color, line = DIM }) {
  const [a, b] = [at(x1, y1, z1), at(x2, y2, z1)];
  g.save();
  g.beginPath();
  g.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  g.clip();
  g.fillStyle = shade(color, -0.6);
  g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  if (y2 > EYE.y) face(g, [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]], shade(color, -0.12), line);
  if (y1 < EYE.y) face(g, [[x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2]], shade(color, -0.45), line);
  if (x1 < EYE.x) face(g, [[x1, y1, z1], [x1, y1, z2], [x1, y2, z2], [x1, y2, z1]], shade(color, -0.45), line);
  if (x2 > EYE.x) face(g, [[x2, y1, z1], [x2, y1, z2], [x2, y2, z2], [x2, y2, z1]], shade(color, -0.2), line);
  g.restore();
  g.beginPath();
  g.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  ink(g, null, line);
}

// ---- Landeflächen -------------------------------------------------------------------------------
// Einheitliche Sprache in allen Räumen: Die helle Oberkante beginnt genau bei p.y und reicht genau von x1
// bis x2, darum liegt außen eine kräftige Tintenkontur. Nichts anderes in der Kulisse sieht so aus.

/** Deckfläche eines Bretts bis zur Tiefe z samt Wandschatten; danach kommt, was darauf steht, dann boardFront. */
export function boardTop(g, p, { z = DEPTH, color, th = 26, shadow = true }) {
  if (shadow) wallShadow(g, corners(p.x1, p.y, p.x2, p.y + th, 0, z));
  face(g, [[p.x1, p.y, 0], [p.x2, p.y, 0], [p.x2, p.y, z], [p.x1, p.y, z]], color, { c: INK, w: 3 });
}

/** Schnittkante: Pappe von der Seite – helle Deckschicht, Wellen, untere Deckschicht. */
export function boardFront(g, x1, x2, y, { th = 26, color = '#B98347' } = {}) {
  g.fillStyle = INK;
  g.beginPath();
  g.rect(x1 - EDGE_W, y - EDGE_W, x2 - x1 + EDGE_W * 2, th + EDGE_W * 2);
  g.fill();
  g.fillStyle = color;
  g.fillRect(x1, y, x2 - x1, th);
  waves(g, x1, x2, y + LIP_H + 1, th - LIP_H - 5, shade(color, -0.45));
  g.fillStyle = shade(color, -0.22);
  g.fillRect(x1, y + th - 4, x2 - x1, 4);
  g.fillStyle = LIP;
  g.fillRect(x1, y, x2 - x1, LIP_H);
}

/** Wellpappe: Zickzack aus Bögen zwischen y und y + h */
export function waves(g, x1, x2, y, h, c, step = 13) {
  g.save();
  g.beginPath();
  g.rect(x1, y, x2 - x1, h);
  g.clip();
  g.beginPath();
  g.moveTo(x1 - step, y + h / 2);
  for (let x = x1 - step, up = 1; x < x2 + step; x += step, up = -up) g.quadraticCurveTo(x + step / 2, y + h / 2 - up * h * 0.95, x + step, y + h / 2);
  g.strokeStyle = c;
  g.lineWidth = 2.5;
  g.stroke();
  g.restore();
}

/** Runde Sitzstange (Holz) mit Schnittfläche am Ende, das zur Mitte zeigt. */
export function logPerch(g, x1, x2, y, r, { th = 24, color = '#A06C3C', shadow = true } = {}) {
  if (shadow) wallShadow(g, corners(x1, y, x2, y + th, -10, 10));
  const cap = 8;
  const shape = (grow) => {
    g.beginPath();
    g.moveTo(x1 + cap, y - grow);
    g.lineTo(x2 - cap, y - grow);
    g.ellipse(x2 - cap, y + th / 2, cap + grow, th / 2 + grow, 0, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x1 + cap, y + th + grow);
    g.ellipse(x1 + cap, y + th / 2, cap + grow, th / 2 + grow, 0, Math.PI / 2, Math.PI * 1.5);
    g.closePath();
  };
  shape(EDGE_W);
  g.fillStyle = INK;
  g.fill();
  g.save();
  shape(0);
  g.clip();
  g.fillStyle = color;
  g.fillRect(x1, y, x2 - x1, th);
  g.fillStyle = shade(color, -0.35);
  g.fillRect(x1, y + th - 7, x2 - x1, 7);
  // Rinde
  g.strokeStyle = shade(color, -0.5);
  g.lineWidth = 2;
  for (let x = x1 + 24; x < x2 - 50; x += 38 + r() * 46) {
    g.beginPath();
    g.moveTo(x, y + 13 + r() * 2);
    g.quadraticCurveTo(x + 12, y + 17, x + 26 + r() * 12, y + 14);
    g.stroke();
  }
  g.fillStyle = LIP;
  g.fillRect(x1, y, x2 - x1, LIP_H - 1);
  g.restore();
  // Schnittfläche mit Jahresring
  const end = x2 < EYE.x ? x2 - cap : x1 > EYE.x ? x1 + cap : null;
  if (end != null) {
    disc(g, end, y + th / 2, cap, th / 2, LIP, { c: INK, w: 2.5 });
    disc(g, end, y + th / 2, cap * 0.45, th * 0.24, null, { c: '#A97B45', w: 2 });
  }
}

/** Seil bis zur Oberkante der Bühne, mit Schatten auf der Wand. */
export function rope(g, x, y1, y2, { z = 0, shadow = true } = {}) {
  if (shadow) lineShadow(g, [[x, y1, z], [x, y2, z]], 6);
  const [a, b] = [at(x, y1, z), at(x, y2, z)];
  stroke(g, [a, b], DIM.c, 9);
  stroke(g, [a, b], '#8D7448', 5);
  g.setLineDash([4, 7]);
  stroke(g, [a, b], '#C3A76E', 4);
  g.setLineDash([]);
}

// ---- Raum ---------------------------------------------------------------------------------------

/** Vorderkante des Bodens: Hier ist die Pappe abgeschnitten. */
export const STAGE_CUT = 864;
const cutZ = FOCUS * ((GROUND - EYE.y) / (STAGE_CUT - EYE.y) - 1);

/** Bodenfläche als Ausschnitt; paint(zVorne, zHinten) legt das Muster darauf. */
export function floor(g, color, paint, back = DEPTH) {
  const pts = [[-600, GROUND, cutZ], [W + 600, GROUND, cutZ], [W + 600, GROUND, back], [-600, GROUND, back]];
  g.save();
  path(g, pts.map((p) => at(...p)));
  g.fillStyle = color;
  g.fill();
  g.clip();
  paint?.(cutZ, back);
  g.restore();
}

/** Lauffläche der Vögel (y = GROUND) als lange Pappleiste, davor die Schnittkante der Bühne. */
export function walkway(g, color) {
  g.fillStyle = SHADE;
  g.fillRect(0, GROUND + 20, W, 16);
  boardFront(g, -20, W + 20, GROUND, { th: 20, color });
  // gedämpft: Die Schnittkante ist Rahmen, keine Landefläche
  g.fillStyle = '#7A5A3C';
  g.fillRect(0, STAGE_CUT, W, 60);
  waves(g, 0, W, STAGE_CUT + 8, 22, '#4E3726', 17);
  g.fillStyle = '#94714B';
  g.fillRect(0, STAGE_CUT, W, 6);
  g.fillStyle = '#5C4230';
  g.fillRect(0, STAGE_CUT + 32, W, 8);
  stroke(g, [[0, STAGE_CUT], [W, STAGE_CUT]], INK, 5);
}

/** Schuhkarton-Zimmer: Rückwand, Seitenwände, Decke. wall(g) bemalt die Rückwand in Raumkoordinaten. */
export function room(g, top, { back, left, right, ceiling, wall }) {
  g.fillStyle = back;
  g.fillRect(0, -top, W, GROUND + top);
  onPlane(g, DEPTH, wall);
  const y0 = -top;
  face(g, [[0, y0, 0], [0, y0, DEPTH], [0, GROUND, DEPTH], [0, GROUND, 0]], left);
  face(g, [[W, y0, 0], [W, y0, DEPTH], [W, GROUND, DEPTH], [W, GROUND, 0]], right);
  face(g, [[0, y0, 0], [W, y0, 0], [W, y0, DEPTH], [0, y0, DEPTH]], ceiling);
  // Schatten der linken Wand und der Decke auf der Rückwand
  const [dx, dy] = [LIGHT.x * DEPTH, y0 + LIGHT.y * DEPTH];
  face(g, [[0, y0], [W, y0], [W, dy], [dx, dy], [dx, GROUND], [0, GROUND]].map(([x, y]) => [x, y, DEPTH]), SHADE, null);
}
