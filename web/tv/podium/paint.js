// Was auf die Pappe gedruckt ist: ein gemeinsames Bild (1024 × 1024) mit Figuren, Kronen, Kartonfronten,
// Wellpappe-Kante und Papierfaser. Die Umrisse der Figuren liest outline.js aus dem gemalten Bild ab.
import { crownSeat, hasOwnHat, paintStandee } from '../../shared/avatar-art.js';
import { FRAMES, hatLayer, paintPiece } from '../../shared/figures.js';
import { simplify, traceOutline } from './outline.js';
import { BOX_W } from './plan.js';

export const SHEET = 1024;
const INK = '#1B1630';
const CARDBOARD = '#C99A5B';
const SPLIT = 256;
const FIGURE = (i) => [i * SPLIT, 0, 256, 512];
const CROWN = (i) => [i * SPLIT, 512, 192, 192];
export const FRONT = (i) => [i * SPLIT, 704, 256, 256];
// Zwischen den Kronen ist Platz für glatte Pappe und weißes Papier (Eckfarbe färbt es ein)
export const KRAFT = [196, 516, 56, 184];
export const PAPER = [452, 516, 56, 184];
export const EDGE = [0, 970, 1024, 40]; // läuft waagerecht nahtlos um

export const circle = (r, n = 44) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);

// ---------- Malen ----------
function inCell(g, [x, y, w, h], fn) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  fn();
  g.restore();
}

/** Eigener Zufall: Pappe sieht bei jedem Aufbau gleich aus. */
function seeded(n) {
  let s = n >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fibres(g, w, h, rnd, n, dark, light) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() < 0.5 ? dark : light;
    g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 14, 1);
  }
}

function paintEdge(g) {
  const [, y, w, h] = EDGE;
  g.fillStyle = '#9a7040';
  g.fillRect(0, y - 6, w, h + 12);
  g.fillStyle = '#6b4824';
  g.fillRect(0, y + 6, w, h - 12);
  g.strokeStyle = '#e3b877';
  g.lineWidth = 7;
  g.beginPath();
  for (let x = -4; x <= w + 4; x += 2) g.lineTo(x, y + h / 2 + Math.sin((x / 32) * Math.PI * 2) * (h / 2 - 9));
  g.stroke();
  g.fillStyle = '#dcae6c';
  g.fillRect(0, y - 6, w, 12);
  g.fillRect(0, y + h - 6, w, 12);
}

/** Zwei Pfeile „hier ist oben“, wie auf jedem Umzugskarton. */
function paintThisWayUp(g, x, y) {
  g.fillStyle = 'rgba(27, 22, 48, 0.5)';
  for (const dx of [0, 18]) {
    g.beginPath();
    for (const [px, py] of [[0, 9], [7, 0], [14, 9], [9.5, 9], [9.5, 22], [4.5, 22], [4.5, 9]]) g.lineTo(x + dx + px, y + py);
    g.fill();
  }
  g.fillRect(x, y + 25, 32, 3);
}

/** Vorderseite eines Kartons. h: Höhe des Kartons in Einheiten (gemalt wird im selben Seitenverhältnis). */
function paintFront(g, i, e, h, solo) {
  const s = frontScale(h);
  inCell(g, FRONT(i), () => {
    const w = BOX_W;
    g.scale(s, s);
    const rnd = seeded(71 + i * 13);
    g.fillStyle = e.win ? '#D9AC66' : CARDBOARD;
    g.fillRect(-4, -4, w + 40, h + 60);
    fibres(g, w, h, rnd, 260, 'rgba(110, 70, 28, 0.16)', 'rgba(255, 232, 190, 0.18)');
    g.fillStyle = 'rgba(90, 55, 20, 0.16)'; // umgeknickte Kanten
    g.fillRect(0, 0, 4, h);
    g.fillRect(w - 5, 0, 5, h);
    g.fillRect(0, h - 5, w, 5);
    if (h > 110) {
      paintThisWayUp(g, 16, h - 44);
      paintThisWayUp(g, w - 48, h - 44);
    }
    // Klebeband der Naht, vorn umgeschlagen
    const tape = Math.min(34, h * 0.2);
    g.fillStyle = '#EBC04A';
    g.beginPath();
    g.moveTo(w / 2 - 23, -4);
    for (let k = 0; k <= 8; k++) g.lineTo(w / 2 - 23 + (k * 46) / 8, tape - (k % 2 ? 5 : 0));
    g.lineTo(w / 2 + 23, -4);
    g.fill();
    const size = Math.min(150, (h - tape - 4) * 1.08);
    const y = tape + (h - tape) / 2 + size * 0.04;
    if (solo) paintStar(g, w / 2, y, size * 0.44, e.color);
    else {
      g.font = `800 ${size}px 'Bricolage Grotesque', 'Nunito', sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = Math.max(6, size * 0.09);
      g.strokeStyle = INK;
      g.strokeText(String(e.place), w / 2, y);
      g.fillStyle = e.color;
      g.fillText(String(e.place), w / 2, y);
    }
  });
}
export const frontScale = (h) => Math.min(1, 254 / h);

function paintStar(g, x, y, r, color) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    g.lineTo(x + Math.cos(a) * r * (i % 2 ? 0.46 : 1), y + Math.sin(a) * r * (i % 2 ? 0.46 : 1));
  }
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = r * 0.22;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = color;
  g.fill();
}

// ---------- Pappfiguren ----------
const { x: X0, y: Y0, w: VIEW_W, h: VIEW_H } = FRAMES.cutout;
const FOOT = 198; // hier steht die Figur auf (Figurenmaß, y nach unten)
const FINE = 0.45; // so genau folgt die Schere dem Rand
const PLAIN = [[-80, 0], [80, 0], [76, 60], [62, 130], [30, 170], [-30, 170], [-62, 130], [-76, 60]]; // falls sich das Bild nicht auslesen lässt

/** Umriss eines Bildes in Einheiten (y nach oben, gegen den Uhrzeigersinn). paint(g) malt w × h Bildpunkte, back rechnet zurück. */
function cutAround(w, h, paint, back) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  paint(g);
  const data = g.getImageData(0, 0, w, h)?.data;
  const poly = data && traceOutline((x, y) => data[(y * w + x) * 4 + 3], w, h);
  c.width = c.height = 1;
  return poly ? simplify(poly.map(back), FINE).reverse() : null;
}

/** Ausschnitt [links, rechts, unten, oben] so groß wie möglich ins Feld setzen: { s, map } mit Stelle im gemeinsamen Bild. */
function place(poly, [cx, cy, w, h]) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((w - 8) / (x1 - x0), (h - 8) / (y1 - y0));
  const [ox, oy] = [w / 2 - ((x0 + x1) / 2) * s, h / 2 + ((y0 + y1) / 2) * s];
  return { s, ox, oy, map: (x, y) => [cx + ox + x * s, cy + oy - y * s] };
}

/** Figur samt Hut: Einheiten um die Fußmitte, wie überall auf dem Podest y nach oben. */
function paintFigureCell(g, i, e, o) {
  const poly = cutAround(VIEW_W, VIEW_H, (c) => paintStandee(c, e, VIEW_W, o), ([x, y]) => [x + X0 - 100, FOOT - y - Y0]) ?? PLAIN;
  const cell = FIGURE(i);
  const { s, ox, oy, map } = place(poly, cell);
  inCell(g, cell, () => {
    g.fillStyle = INK; // reicht über den Rand hinaus: keine hellen Säume an der Schnittkante
    g.fillRect(0, 0, cell[2], cell[3]);
    g.translate(ox + (X0 - 100) * s, oy - (FOOT - Y0) * s);
    paintStandee(g, e, VIEW_W * s, o);
  });
  return { poly, map };
}

/**
 * Krone als eigenes Pappteil: Einheiten um die Mitte ihres unteren Rands, schon in der Größe für diesen Kopf. Hinter den Augen
 * (Frosch) sitzt sie etwas höher, sonst verschwindet sie hinter dem Papierrand der Figur.
 */
function paintCrownCell(g, i, e) {
  const seat = crownSeat(e);
  const crown = hatLayer('krone', e.color, { y: -2, s: seat.s });
  const W = 140;
  const poly = cutAround(W, W, (c) => {
    c.translate(W / 2 - 100, 100);
    paintPiece(c, crown);
  }, ([x, y]) => [x - W / 2, 100 - y]) ?? [[-50, -10], [50, -10], [50, 50], [-50, 50]];
  const cell = CROWN(i);
  const { s, ox, oy, map } = place(poly, cell);
  inCell(g, cell, () => {
    g.fillStyle = INK;
    g.fillRect(0, 0, cell[2], cell[3]);
    g.translate(ox, oy);
    g.scale(s, s);
    g.translate(-100, 0);
    paintPiece(g, crown);
  });
  return { poly, map, y: FOOT - seat.y - 2 + (seat.behind ? 16 : 0), behind: seat.behind };
}

/** Untergrund des gemeinsamen Blatts: Karton, Papier, Schnittkante. */
export function paintSheet(g) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = CARDBOARD;
  g.fillRect(0, 0, SHEET, SHEET);
  const rnd = seeded(5);
  g.save();
  g.translate(KRAFT[0] - 4, KRAFT[1] - 4);
  fibres(g, 60, 192, rnd, 200, 'rgba(110, 70, 28, 0.18)', 'rgba(255, 232, 190, 0.2)');
  g.restore();
  g.fillStyle = '#ffffff';
  g.fillRect(PAPER[0] - 4, PAPER[1] - 4, 64, 192);
  g.save();
  g.translate(PAPER[0] - 4, PAPER[1] - 4);
  fibres(g, 60, 192, rnd, 90, 'rgba(60, 40, 90, 0.05)', 'rgba(255, 255, 255, 0.2)');
  g.restore();
  paintEdge(g);
}

/**
 * Karton-Vorderseite und Pappfigur des i-ten Eintrags aufs Blatt. e: Eintrag des Podests (mood: siehe MOODS), h: Kartonhöhe,
 * solo: allein gespielt (Stern statt Platzziffer, keine Krone), season: Partyhut für alle ohne eigene Kopfbedeckung.
 * @param {CanvasRenderingContext2D} g
 * @returns {{poly:number[][], map:(x:number,y:number)=>number[], crown:object|null}} was auszuschneiden ist
 */
export function paintEntry(g, i, e, h, { solo = false, season = false } = {}) {
  paintFront(g, i, e, h, solo);
  const { mood } = e;
  if (e.win && !solo) return { ...paintFigureCell(g, i, e, { mood, hat: 'krone', bare: true }), crown: paintCrownCell(g, i, e) };
  return { ...paintFigureCell(g, i, e, { mood, hat: season && !solo && !hasOwnHat(e) ? 'party' : undefined }), crown: null };
}
