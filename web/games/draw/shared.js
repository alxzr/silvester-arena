// Gemeinsame Konstanten für TV- und Handy-Seite von Malen & Raten.

import { RUBBER } from './raster.js';

export { RUBBER };

/** Zeichenfläche: quadratisch – passt hochkant aufs Handy wie quer auf den TV (Tafel 844 × 844). */
export const BOARD_W = 844;
export const BOARD_H = 844;
export const ASPECT = BOARD_W / BOARD_H;

/** Alte Palette – nutzt der Avatar-Editor (Weiß = Radierer dort). */
export const COLORS = ['#1d1d24', '#e8423f', '#f39c12', '#f7d51d', '#2ecc71', '#2d8cf0', '#9b59b6', '#8b5a2b', '#ff8fc7', '#ffffff'];
export const ERASER = '#ffffff';

/** Malen & Raten: 14 gut unterscheidbare Farben (2 Reihen à 7 am Handy). */
export const PALETTE = [
  { c: '#1d1d24', n: 'Schwarz' },
  { c: '#e53935', n: 'Rot' },
  { c: '#ff8a1f', n: 'Orange' },
  { c: '#ffd21f', n: 'Gelb' },
  { c: '#7cc843', n: 'Hellgrün' },
  { c: '#1f8a4c', n: 'Dunkelgrün' },
  { c: '#3ab8f0', n: 'Hellblau' },
  { c: '#8a8d96', n: 'Grau' },
  { c: '#ffffff', n: 'Weiß' },
  { c: '#8b5a2b', n: 'Braun' },
  { c: '#f6c79c', n: 'Hautfarbe' },
  { c: '#ff8fc7', n: 'Rosa' },
  { c: '#9b4dca', n: 'Lila' },
  { c: '#1f4fd1', n: 'Blau' },
];
export const INKS = PALETTE.map((x) => x.c);
/** Strichstärken relativ zur Tafelbreite: fein, mittel, dick. */
export const SIZES = [0.008, 0.018, 0.04];
/** Der Radierer ist etwas breiter als der Stift. */
export const RUBBER_SCALE = 1.8;

/** Obergrenzen gegen Datenfluten – Handy und TV prüfen dieselben, sonst läuft „Rückgängig“ auseinander. */
export const MAX_OPS = 600;
/** Werte eines einzelnen Strichs. */
export const MAX_STROKE_VALUES = 20_000;
// Alle Striche zusammen – die Zeichnung geht beim Neu-Synchronisieren komplett ans Handy, und der Relay
// trennt den TV bei Nachrichten über 1 MiB (dann käme jede Neusynchronisation wieder an dieselbe Grenze)
export const MAX_TOTAL_VALUES = 120_000;
export const totalValues = (ops) => ops.reduce((n, s) => n + (s.p?.length ?? 2), 0);

/**
 * Zeichnet einen Strich {c, w, p:[x,y,x,y,…]} (normierte Koordinaten) als geglättete Kurve
 * (Quadratik durch die Mittelpunkte). `from` = Index des ersten neuen Werts in `p`: dann wird nur
 * das Ende nachgezogen – passend zum bereits gezeichneten Anfang.
 * Mit `erase` radiert der Radierer (RUBBER) auf einer transparenten Fläche.
 */
export function drawStroke(g, s, W, H, from = 0, { erase = false } = {}) {
  const p = s.p;
  const n = p.length >> 1;
  if (n < 1) return;
  const lw = Math.max(1, s.w * W);
  const rubber = erase && s.c === RUBBER;
  if (rubber) g.globalCompositeOperation = 'destination-out';
  g.strokeStyle = s.c;
  g.fillStyle = s.c;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const X = (i) => p[2 * i] * W;
  const Y = (i) => p[2 * i + 1] * H;
  if (n === 1) {
    g.beginPath();
    g.arc(X(0), Y(0), lw / 2, 0, Math.PI * 2);
    g.fill();
  } else {
    // Segment i (1 … n-2) läuft von der Mitte (i-1,i) über Punkt i zur Mitte (i,i+1).
    const first = Math.max(1, (from >> 1) - 1);
    g.beginPath();
    if (first <= 1) g.moveTo(X(0), Y(0));
    else g.moveTo((X(first - 1) + X(first)) / 2, (Y(first - 1) + Y(first)) / 2);
    for (let i = first; i < n - 1; i++) {
      g.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
    }
    g.lineTo(X(n - 1), Y(n - 1));
    g.stroke();
  }
  if (rubber) g.globalCompositeOperation = 'source-over';
}

/**
 * Hinweis „_ _ R _ _“ (Zeichen mit Leerzeichen getrennt) → Kacheln.
 * @returns {{ch:string, kind:'blank'|'letter'|'gap'|'sign'}[]}
 */
export function hintTiles(hint) {
  const chars = [...String(hint ?? '')].filter((_, i) => i % 2 === 0);
  return chars.map((ch) => {
    if (ch === '_') return { ch: '', kind: 'blank' };
    if (ch === ' ') return { ch: '', kind: 'gap' };
    return { ch, kind: /[\p{L}\p{N}]/u.test(ch) ? 'letter' : 'sign' };
  });
}

/** Papierkörnung: einmal als kleine Kachel erzeugt und als CSS-Hintergrund wiederholt. */
let grainUrl = '';
export function paperGrain() {
  if (grainUrl) return grainUrl;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  let seed = 0x2f6b1;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const v = seed >>> 24;
    img.data[i] = 110;
    img.data[i + 1] = 84;
    img.data[i + 2] = 48;
    img.data[i + 3] = v > 210 ? 18 : v > 120 ? 8 : 0;
  }
  g.putImageData(img, 0, 0);
  grainUrl = c.toDataURL('image/png');
  return grainUrl;
}

// ---- Strich-Glättung / Punktreduktion (läuft am Handy, während gemalt wird) ----

/**
 * Reduziert Eingabepunkte online: Punkte, die zu dicht liegen, fallen weg, und auf (fast) geraden
 * Stücken bleiben nur Anfang und Ende. Der jeweils letzte Punkt ist ein „Kandidat“, der sich noch
 * verschieben kann; erst bestätigte Punkte werden gesendet (und nie mehr geändert).
 * Alle Koordinaten normiert (0..1), auf 3 Stellen gerundet wie im Protokoll.
 */
export class StrokeReducer {
  constructor({ minDist = 0.0035, tol = 0.0022, maxSkip = 0.05 } = {}) {
    this.minDist = minDist;
    this.tol = tol;
    this.maxSkip = maxSkip;
    this.last = null;
    this.cand = null;
    this.skipped = [];
  }

  /** Neuer Strich: liefert den ersten (bestätigten) Punkt. */
  start(x, y) {
    this.last = [x, y];
    this.cand = null;
    this.skipped = [];
    return [x, y];
  }

  /** Nimmt einen Rohpunkt; liefert neu bestätigte Werte [x,y,…] (oft leer). */
  add(x, y) {
    if (!this.last) return this.start(x, y);
    const [lx, ly] = this.last;
    if (Math.hypot(x - lx, y - ly) < this.minDist) return [];
    if (!this.cand) {
      this.cand = [x, y];
      return [];
    }
    // Liegen Kandidat und alle übersprungenen Punkte nah an der Sehne last → neu? Dann gerade weiter.
    const chord = Math.hypot(x - lx, y - ly);
    const [cx, cy] = this.cand;
    const forward = (cx - lx) * (x - cx) + (cy - ly) * (y - cy) > 0;
    if (forward && chord <= this.maxSkip) {
      const pts = [...this.skipped, this.cand];
      if (pts.every(([px, py]) => distToLine(px, py, lx, ly, x, y) <= this.tol)) {
        this.skipped.push(this.cand);
        this.cand = [x, y];
        return [];
      }
    }
    const out = this.cand;
    this.last = out;
    this.skipped = [];
    this.cand = [x, y];
    return [...out];
  }

  /** Strichende: der Kandidat wird bestätigt. */
  end() {
    const c = this.cand;
    this.cand = null;
    this.skipped = [];
    if (!c) return [];
    this.last = c;
    return [...c];
  }

  /** Noch unbestätigter letzter Punkt (für die Live-Vorschau am Handy). */
  get tail() {
    return this.cand;
  }
}

function distToLine(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(px - ax, py - ay);
  return Math.abs((px - ax) * dy - (py - ay) * dx) / len;
}

/** Länge eines Strichs (normiert). */
export function pathLength(p) {
  let len = 0;
  for (let i = 2; i + 1 < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return len;
}

// ---- Zeitraffer bei der Auflösung ----

/**
 * Zeitplan fürs Nachzeichnen: jede Operation bekommt ein Zeitfenster [start, end) in ms,
 * proportional zur Strichlänge (plus kleiner Grundzeit, damit Punkte/Füllungen sichtbar „passieren“).
 * @returns {{start:number, end:number}[]}
 */
export function replaySchedule(ops, total = 3500) {
  const weights = ops.map((op) => (op.k === 'f' ? 0.12 : 0.04 + pathLength(op.p ?? [])));
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  return weights.map((w) => {
    const start = t;
    t += sum > 0 ? (w / sum) * total : 0;
    return { start, end: t };
  });
}

/** Wie viele Punkte eines Strichs sind zum Zeitpunkt t (ms) im Zeitfenster w schon gezeichnet? */
export function replayPoints(op, w, t) {
  const n = (op.p?.length ?? 0) >> 1;
  if (t >= w.end) return n;
  if (t < w.start) return 0;
  return Math.max(1, Math.min(n, Math.ceil(((t - w.start) / Math.max(1, w.end - w.start)) * n)));
}
