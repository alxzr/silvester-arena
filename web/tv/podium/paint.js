// Was auf die Pappe gedruckt ist: ein gemeinsames Bild (1024 × 1024) mit Gesichtern, Körpern, Hüten, Kartonfronten,
// Wellpappe-Kante und Papierfaser. Umrisse der Figuren stehen hier, weil Schere (mesh.js) und Pinsel dieselben brauchen.
import { darken, hash, hasOwnHat, lighten, paintAvatar } from '../../shared/avatar-art.js';
import { BOX_W } from './plan.js';

export const SHEET = 1024;
const INK = '#1B1630';
const CARDBOARD = '#C99A5B';
const SPLIT = 256;
export const FACE = (i) => [i * SPLIT, 0, 256, 256];
export const BODY = (i) => [i * SPLIT, 256, 256, 256];
export const HAT = (i) => [i * SPLIT, 512, 192, 192];
export const FRONT = (i) => [i * SPLIT, 704, 256, 256];
// Zwischen den Hüten ist Platz für glatte Pappe und weißes Papier (Eckfarbe färbt es ein)
export const KRAFT = [196, 516, 56, 184];
export const PAPER = [452, 516, 56, 184];
export const EDGE = [0, 970, 1024, 40]; // läuft waagerecht nahtlos um

// ---------- Umrisse (Einheiten, y nach oben, gegen den Uhrzeigersinn) ----------
/** Weiche geschlossene Linie durch Stützpunkte. */
function smooth(points, n = 6) {
  const out = [];
  const l = points.length;
  for (let i = 0; i < l; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => points[(i + k + l) % l]);
    if (p1[2]) out.push([p1[0], p1[1]]); // [x, y, 1]: Ecke, gerade weiter
    if (p1[2] && p2[2]) continue;
    for (let k = p1[2] ? 1 : 0; k < n; k++) {
      const t = k / n;
      const at = (d) => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  return out;
}
export const circle = (r, n = 44) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);

/** Körper: Kegel mit runden Schultern; wer gewinnt, reißt die Arme hoch. */
export const BODY_SHAPE = {
  other: smooth([[-66, 0, 1], [66, 0, 1], [60, 34], [54, 70], [38, 96], [0, 104], [-38, 96], [-54, 70], [-60, 34]]),
  win: smooth([[-70, 0, 1], [70, 0, 1], [62, 38], [60, 66], [84, 92], [104, 134], [120, 160], [111, 181], [91, 176], [78, 146], [52, 112], [0, 112],
    [-52, 112], [-78, 146], [-91, 176], [-111, 181], [-120, 160], [-104, 134], [-84, 92], [-60, 66], [-62, 38]]),
};
/** Kopf: Mitte über dem Fuß und Halbmesser. */
export const HEAD = { other: { y: 138, r: 66 }, win: { y: 160, r: 80 } };
export const FACE_R = 80; // so groß ist jedes Gesicht gemalt, auch das der kleineren Köpfe
const crown = [[8, 56], [56, 56], [56, 46], [59, 18], [45, 29], [32, 10], [19, 29], [5, 18], [8, 46]];
export const CROWN_SHAPE = crown.map(([x, y]) => [(x - 32) * 2, (56 - y) * 2]);
const hat = [[-31, 0], ...Array.from({ length: 7 }, (_, i) => [-20 + i * (40 / 6), -6 + Math.abs(i - 3) * 0.8]), [31, 0], [7, 72]];
export const HAT_SHAPE = [...hat, ...Array.from({ length: 9 }, (_, i) => [Math.cos(-0.7 + (i / 8) * (Math.PI + 1.4)) * 11, 82 + Math.sin(-0.7 + (i / 8) * (Math.PI + 1.4)) * 11]), [-7, 72]];

/** Figurenmaß → Stelle im Bildfeld. */
const fit = { body: { s: 1, x: 128, y: 218 }, head: { s: 1.5, x: 128, y: 128 }, crown: { s: 1.6, x: 96, y: 170 }, hat: { s: 1.75, x: 96, y: 176 } };
export const mapping = (kind, cell, scale = 1) => {
  const f = fit[kind];
  return (x, y) => [cell[0] + f.x + x * f.s * scale, cell[1] + f.y - y * f.s * scale];
};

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

function outline(g, poly, map) {
  g.beginPath();
  poly.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](...map(x, y)));
  g.closePath();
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

function paintFaceCell(g, i, e, solo) {
  const f = document.createElement('canvas');
  f.width = f.height = 192;
  // Krone und Partyhut sitzen als eigene Pappteile auf dem Kopf; nur ein selbst gewählter Hut gehört ins Bild
  paintAvatar(f.getContext('2d'), e, 192, (e.win && !solo) || !hasOwnHat(e) ? { hat: 'ohne' } : {});
  inCell(g, FACE(i), () => {
    g.fillStyle = INK;
    g.fillRect(0, 0, 256, 256);
    const disc = (r) => { g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); };
    const R = FACE_R * fit.head.s;
    disc(R - 5);
    g.fillStyle = e.color;
    g.fill();
    disc(R - 17);
    g.fillStyle = '#fffdf7';
    g.fill();
    g.clip();
    g.drawImage(f, 128 - R + 17, 128 - R + 17, 2 * (R - 17), 2 * (R - 17));
  });
  f.width = f.height = 1;
}

function paintBody(g, i, e) {
  const cell = BODY(i);
  const map = mapping('body', [0, 0]);
  inCell(g, cell, () => {
    g.fillStyle = INK;
    g.fillRect(0, 0, 256, 256);
    const poly = BODY_SHAPE[e.win ? 'win' : 'other'];
    outline(g, poly, map);
    g.save();
    g.clip();
    g.fillStyle = e.color;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = darken(e.color, 0.24); // Pulli-Bund
    g.fillRect(0, map(0, 13)[1], 256, 40);
    g.fillStyle = lighten(e.color, 0.45);
    for (let k = 0; k < 3; k++) { // drei Knöpfe, je Person etwas anders
      g.beginPath();
      g.arc(128, map(0, 32 + k * 19)[1], 4.5 + (hash(String(e.name ?? '')) % 2), 0, Math.PI * 2);
      g.fill();
    }
    if (e.win) { // Hände
      g.fillStyle = '#fff4dc';
      for (const x of [-105, 105]) {
        g.beginPath();
        g.arc(...map(x, 166), 17, 0, Math.PI * 2);
        g.fill();
      }
    }
    outline(g, poly, map);
    g.strokeStyle = INK;
    g.lineWidth = 9;
    g.lineJoin = 'round';
    g.stroke();
    g.restore();
  });
}

function paintHat(g, i, e) {
  inCell(g, HAT(i), () => {
    const kind = e.win ? 'crown' : 'hat';
    const map = mapping(kind, [0, 0]);
    g.fillStyle = INK;
    g.fillRect(0, 0, 192, 192);
    const poly = e.win ? CROWN_SHAPE : HAT_SHAPE;
    g.save();
    outline(g, poly, map);
    g.clip();
    const band = (y0, y1, color) => { g.fillStyle = color; g.fillRect(0, map(0, y1)[1], 192, map(0, y0)[1] - map(0, y1)[1]); };
    if (e.win) {
      band(-4, 100, '#F2C14E');
      band(-4, 20, '#E8473F');
      g.fillStyle = INK;
      g.fillRect(0, map(0, 22)[1], 192, 6);
      g.beginPath();
      g.arc(...map(0, 44), 11, 0, Math.PI * 2);
      g.fillStyle = '#FFF4DC';
      g.fill();
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.stroke();
    } else {
      band(-10, 100, e.color);
      band(14, 30, '#ffffff');
      band(46, 60, '#ffffff');
      band(-10, 6, '#ffd34d');
      band(72, 100, '#ffd34d');
    }
    outline(g, poly, map);
    g.lineWidth = 9;
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.stroke();
    g.restore();
  });
}

/**
 * Alles auf ein Blatt. order: Einträge des Podests, heights: Kartonhöhen, solo: allein gespielt (Stern statt Platzziffer).
 * @param {CanvasRenderingContext2D} g
 */
export function paintSheet(g, order, heights, { solo = false } = {}) {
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
  order.forEach((e, i) => {
    paintFaceCell(g, i, e, solo);
    paintBody(g, i, e);
    paintHat(g, i, e);
    paintFront(g, i, e, heights[i], solo);
  });
}
