// Avatar-Kunst für TV und Handy: gemalte Avatare (Striche), Figuren (figures.js) und Sticker
// (werden zu normalen Strichen → altes Datenformat bleibt gültig).
// Reine Logik ist ohne DOM testbar; nur die paint…-Funktionen brauchen einen Canvas-2D-Kontext.
import { hash, lighten } from './colors.js';
import { INK } from './figure-art.js';
import { defaultFigure, hatLayer, hatSeat, paintCutout, paintFigure, shoulders } from './figures.js';

export * from './colors.js';

/** Hintergrund gemalter Avatare, wenn keiner gewählt wurde (wie bisher). */
export const DEFAULT_BG = '#fffdf7';
/** Wählbare Hintergründe im Avatar-Editor (null = Spielerfarbe, hell). */
export const AVATAR_BGS = [DEFAULT_BG, null, '#ffd9e8', '#d6efff', '#dcf7d0', '#fff0b3', '#e4dcff', '#26305e'];

/** Hintergrund eines gemalten Avatars (null im Editor = helle Spielerfarbe). */
export function resolveBg(bg, playerColor) {
  if (bg === null) return lighten(playerColor, 0.55);
  return /^#[0-9a-f]{6}$/i.test(String(bg ?? '')) ? bg : DEFAULT_BG;
}

// ---- Gemalte Avatare -------------------------------------------------------------------

/** Malt Striche {c,w,p} in ein Quadrat der Kantenlänge S (wie die Handy-Zeichenfläche). */
export function paintStrokes(g, strokes, S) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of strokes) {
    const pts = s.p;
    if (!pts || pts.length < 2) continue;
    g.strokeStyle = s.c;
    g.fillStyle = s.c;
    g.lineWidth = Math.max(2, s.w * S);
    if (pts.length === 2) {
      g.beginPath();
      g.arc(pts[0] * S, pts[1] * S, g.lineWidth / 2, 0, Math.PI * 2);
      g.fill();
      continue;
    }
    g.beginPath();
    g.moveTo(pts[0] * S, pts[1] * S);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] * S, pts[i + 1] * S);
    g.stroke();
  }
}

/** Hat dieser Avatar ein leeres Blatt als Grundlage (selbst gemalt, bisheriges Format)? Sonst zeigt er eine Figur. */
export const isDrawn = (p) => !!p.avatar?.strokes?.length && !p.avatar.fig;

/** Figur eines Spielers: selbst gewählt, sonst die vom Raum vergebene Standardfigur (Rückfall: aus dem Namen). */
export const figureOf = (p) => p.avatar?.fig ?? p.figure ?? defaultFigure(p.name, p.color);

/** Trägt der Avatar schon eine eigene Kopfbedeckung (gemalter Hut-Sticker oder Hut der Figur)? */
export const hasOwnHat = (p) => (isDrawn(p) ? !!p.avatar.hat : figureOf(p).hat !== 'ohne');

/**
 * Malt einen Avatar als Quadrat der Kantenlänge S, das rund beschnitten werden darf.
 * @param {{name:string,color:string,figure?:object,avatar?:{strokes?:any[],bg?:string,fig?:object}|null}} p
 * @param {{mood?:string, hat?:string}} [o] hat: andere Kopfbedeckung für die Figur
 */
export function paintAvatar(g, p, S, o = {}) {
  if (isDrawn(p)) {
    g.fillStyle = resolveBg(p.avatar.bg, p.color);
    g.fillRect(0, 0, S, S);
    paintStrokes(g, p.avatar.strokes, S);
  } else {
    paintFigure(g, figureOf(p), p.color, S, { frame: 'disc', strokes: p.avatar?.strokes, ...o });
  }
}

// Selbst Gemaltes als Pappfigur: das Bild als runder Kopf im Ring der Spielerfarbe auf denselben Schultern wie die Figuren
const HEAD = { x: 100, y: 94, r: 77 };
const SHEET = 65; // Halbmesser des Blatts im Ring
const DRAWN_SEAT = { y: 27, s: 0.95, behind: false };
const round = (r) => `M${HEAD.x - r} ${HEAD.y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;

/** Wo Krone und Hut auf der Pappfigur dieses Spielers sitzen (Figurenmaß): { y, s, behind }. */
export const crownSeat = (p) => (isDrawn(p) ? DRAWN_SEAT : hatSeat(figureOf(p)));

/**
 * Jeder Avatar als ausgeschnittene Pappfigur, S breit (Maße: FRAMES.cutout) – auch ein gemalter.
 * @param {{mood?:string, hat?:string, bare?:boolean}} [o] bare: Platz für den Hut, aber ohne ihn (siehe buildFigure)
 */
export function paintStandee(g, p, S, { mood, hat, bare } = {}) {
  if (!isDrawn(p)) return void paintFigure(g, figureOf(p), p.color, S, { mood, hat, bare, frame: 'cutout', strokes: p.avatar?.strokes });
  const picture = (c) => {
    c.save();
    c.beginPath();
    c.arc(HEAD.x, HEAD.y, SHEET, 0, Math.PI * 2);
    c.clip();
    c.translate(HEAD.x - SHEET, HEAD.y - SHEET);
    paintStrokes(c, p.avatar.strokes, SHEET * 2);
    c.restore();
  };
  paintCutout(g, [
    ...shoulders(p.color),
    { d: round(HEAD.r), f: p.color, s: INK, w: 6 },
    { d: round(SHEET), f: resolveBg(p.avatar.bg, p.color), s: null, w: 0, art: picture },
    ...(hat && hat !== 'ohne' && !bare ? [hatLayer(hat, p.color, DRAWN_SEAT)] : []),
  ], S);
}

/** Cache-Schlüssel: ändert sich, sobald sich am Bild etwas ändern würde. */
export function avatarKey(p) {
  const strokes = p.avatar?.strokes?.length ? JSON.stringify(p.avatar.strokes) : '';
  const drawing = strokes ? `${strokes.length}:${hash(strokes)}` : '';
  if (isDrawn(p)) return `d:${drawing}:${p.avatar.bg ?? ''}:${p.color}`;
  return `f:${JSON.stringify(figureOf(p))}:${drawing}:${p.color}`;
}

// ---- Sticker ------------------------------------------------------------------------------
// Jeder Sticker wird beim Platzieren zu normalen Strichen. Flächen entstehen aus einem
// Zickzack-Strich (ein Strich statt vieler) – so bleibt der Avatar klein und jeder TV kann ihn anzeigen.

const r3 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

/** Füllt ein Polygon (normierte Punkte) mit einem Zickzack-Strich der Breite w. */
export function zigzagFill(poly, w) {
  const ys = poly.map((q) => q[1]);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const step = w * 0.75;
  const out = [];
  let flip = false;
  for (let y = top + w / 2; y <= bottom - w / 2 + 1e-9; y += step) {
    const xs = [];
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    let a = xs[0] + w / 2;
    let b = xs[xs.length - 1] - w / 2;
    if (b < a) a = b = (xs[0] + xs[xs.length - 1]) / 2;
    if (flip) out.push(b, y, a, y);
    else out.push(a, y, b, y);
    flip = !flip;
  }
  if (!out.length) {
    const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length;
    const cy = poly.reduce((s, q) => s + q[1], 0) / poly.length;
    out.push(cx, cy);
  }
  return out;
}

const ring = (cx, cy, rx, ry = rx, n = 20, a0 = 0, a1 = Math.PI * 2) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });

const flat = (pts) => pts.flat();

/** Sticker-Bausteine in lokalen Koordinaten um (0,0), Größe ~1 (wird skaliert). */
const STICKER_SHAPES = {
  hat: {
    label: 'Partyhut', scale: 0.34,
    make: (pc) => [
      { c: pc, w: 0.12, fill: [[0, -0.55], [0.36, 0.42], [-0.36, 0.42]] },
      { c: '#ffffff', w: 0.07, p: [[-0.13, 0.0], [0.16, -0.08]] },
      { c: '#ffffff', w: 0.07, p: [[-0.27, 0.3], [0.28, 0.2]] },
      { c: '#ffd34d', w: 0.1, p: [[-0.42, 0.46], [-0.2, 0.5], [0, 0.46], [0.2, 0.5], [0.42, 0.46]] },
      { c: '#ffd34d', w: 0.26, p: [[0, -0.6]] },
    ],
  },
  glasses: {
    label: 'Brille', scale: 0.4,
    make: () => [
      { c: '#1d1d24', w: 0.07, p: ring(-0.25, 0, 0.19) },
      { c: '#1d1d24', w: 0.07, p: ring(0.25, 0, 0.19) },
      { c: '#1d1d24', w: 0.07, p: [[-0.07, -0.02], [0, -0.06], [0.07, -0.02]] },
      { c: '#1d1d24', w: 0.06, p: [[-0.44, -0.03], [-0.56, -0.08]] },
      { c: '#1d1d24', w: 0.06, p: [[0.44, -0.03], [0.56, -0.08]] },
    ],
  },
  shades: {
    label: 'Sonnenbrille', scale: 0.42,
    make: () => [
      { c: '#15151f', w: 0.08, fill: [[-0.48, -0.14], [-0.06, -0.14], [-0.1, 0.12], [-0.2, 0.18], [-0.4, 0.14]] },
      { c: '#15151f', w: 0.08, fill: [[0.06, -0.14], [0.48, -0.14], [0.4, 0.14], [0.2, 0.18], [0.1, 0.12]] },
      { c: '#15151f', w: 0.06, p: [[-0.5, -0.13], [0.5, -0.13]] },
      { c: '#ffffff', w: 0.05, p: [[-0.36, -0.06], [-0.26, -0.06]] },
      { c: '#ffffff', w: 0.05, p: [[0.18, -0.06], [0.28, -0.06]] },
    ],
  },
  moustache: {
    label: 'Schnurrbart', scale: 0.36,
    make: () => [
      { c: '#3b2416', w: 0.2, p: [[0, -0.04], [-0.16, -0.12], [-0.32, -0.08], [-0.42, 0.0], [-0.5, -0.1]] },
      { c: '#3b2416', w: 0.2, p: [[0, -0.04], [0.16, -0.12], [0.32, -0.08], [0.42, 0.0], [0.5, -0.1]] },
    ],
  },
  beard: {
    label: 'Bart', scale: 0.5,
    make: () => [
      { c: '#5a3620', w: 0.16, p: ring(0, -0.2, 0.42, 0.5, 14, Math.PI * 0.02, Math.PI * 0.98) },
      { c: '#5a3620', w: 0.12, fill: [[-0.3, 0.12], [0.3, 0.12], [0.16, 0.36], [0, 0.4], [-0.16, 0.36]] },
      { c: '#5a3620', w: 0.13, p: [[-0.2, -0.04], [-0.06, -0.1], [0.06, -0.1], [0.2, -0.04]] },
    ],
  },
  crown: {
    label: 'Krone', scale: 0.36,
    make: () => [
      { c: '#ffc21a', w: 0.1, fill: [[-0.45, 0.02], [0.45, 0.02], [0.45, 0.32], [-0.45, 0.32]] },
      { c: '#ffc21a', w: 0.08, fill: [[-0.45, 0.06], [-0.45, -0.34], [-0.16, 0.06]] },
      { c: '#ffc21a', w: 0.08, fill: [[-0.2, 0.06], [0, -0.46], [0.2, 0.06]] },
      { c: '#ffc21a', w: 0.08, fill: [[0.16, 0.06], [0.45, -0.34], [0.45, 0.06]] },
      { c: '#e8423f', w: 0.14, p: [[0, 0.17]] },
      { c: '#2d8cf0', w: 0.11, p: [[-0.28, 0.17]] },
      { c: '#2ecc71', w: 0.11, p: [[0.28, 0.17]] },
    ],
  },
  bow: {
    label: 'Fliege', scale: 0.32,
    make: (pc) => [
      { c: pc, w: 0.12, fill: [[0, 0], [-0.5, -0.28], [-0.5, 0.28]] },
      { c: pc, w: 0.12, fill: [[0, 0], [0.5, -0.28], [0.5, 0.28]] },
      { c: '#1d1d24', w: 0.22, p: [[0, 0]] },
    ],
  },
  star: {
    label: 'Stern', scale: 0.2,
    make: () => {
      const pts = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 0.22 : 0.5; return [Math.cos(a) * r, Math.sin(a) * r]; });
      return [{ c: '#ffc21a', w: 0.1, fill: pts }];
    },
  },
  heart: {
    label: 'Herz', scale: 0.18,
    make: () => {
      const pts = Array.from({ length: 24 }, (_, i) => { const t = (i / 24) * Math.PI * 2; return [0.03 * 16 * Math.sin(t) ** 3, -0.03 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; });
      return [{ c: '#ff4f7b', w: 0.12, fill: pts }];
    },
  },
};

export const STICKERS = Object.entries(STICKER_SHAPES).map(([id, s]) => ({ id, label: s.label }));

/**
 * Sticker als Striche, mittig an (x, y) platziert (normierte Koordinaten).
 * @param {string} id
 * @param {number} x
 * @param {number} y
 * @param {{color?:string, scale?:number}} [o] color = Spielerfarbe (Hut, Fliege)
 * @returns {{c:string,w:number,p:number[]}[]}
 */
export function stickerStrokes(id, x, y, o = {}) {
  const def = STICKER_SHAPES[id];
  if (!def) return [];
  const k = def.scale * (o.scale ?? 1);
  const tf = ([px, py]) => [x + px * k, y + py * k];
  const width = (v) => Math.round(Math.min(0.08, Math.max(0.004, v * k)) * 1000) / 1000;
  const out = [];
  for (const part of def.make(o.color ?? '#e8423f')) {
    const w = width(part.w);
    if (!part.fill) {
      out.push({ c: part.c, w, p: flat(part.p.map(tf)).map(r3) });
      continue;
    }
    const poly = part.fill.map(tf);
    out.push({ c: part.c, w, p: zigzagFill(poly, w).map(r3) });
    // dünne Kontur glättet die Zickzack-Kanten
    out.push({ c: part.c, w: Math.max(0.004, Math.round(w * 500) / 1000), p: flat([...poly, poly[0]]).map(r3) });
  }
  return out;
}
