// Minigolf – Grafik im Bastel-Stil: alles von oben, ausgeschnitten, mit Tintenrand und hartem Schatten.
//
// Zwei Ebenen (siehe tv.js):
//   • statisch (einmal pro Bahn): Kulisse über die volle Bühnenbreite (paintBackdrop, Bildschirm-
//     Koordinaten) und die Bahn selbst (paintCourse, Spielfeld-Koordinaten 1600 × 900 über fitView)
//   • bewegt (pro Bild): Bänder, Wind, Kamine/Röhren, Propeller, Pendel/Schieber, Fahne, Bälle,
//     Zielhilfe, Konfetti, Schneefall.
// Bewusst ohne shadowBlur, Verläufe und filter – der TV ist ein schwaches Android-WebView.
// „u“ = Spielfeld-Einheiten je Bildschirm-Pixel (1/s): Strichstärken bleiben auf dem Bildschirm gleich.
import { FIELD, HOLE_R, PORTAL_R, spinnerSegment, moverState, windAccel } from './physics.js';

const TAU = Math.PI * 2;
export const INK = '#1B1630';
const SHADOW = 'rgba(12, 10, 32, 0.5)';
const PAPER = '#FFF4DC';
export const PORTAL_COLORS = ['#B38CFF', '#2ED3E6'];
/** Ball auf dem Bildschirm: Außenradius in px (≥ 36 px Durchmesser). Die Physik rechnet weiter mit BALL_R. */
export const BALL_SCREEN_R = 19;

// ---------- Hilfen ----------
export function seeded(seed) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function path(g, pts, closed) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}

function bounds(poly) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function wallSegments(c) {
  const segs = [];
  for (const w of c.walls) {
    const pts = w.points ?? w;
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
    if (w.closed) segs.push([pts[pts.length - 1], pts[0]]);
  }
  return segs;
}

/** Spielflächen: normalerweise die erste Bande; bei rooms:true alle geschlossenen (getrennte Räume). */
export function courseAreas(c) {
  return c.rooms ? c.walls.filter((w) => w.closed).map((w) => w.points) : [c.walls[0].points ?? c.walls[0]];
}

function areaPath(g, areas) {
  g.beginPath();
  for (const a of areas) {
    g.moveTo(a[0][0], a[0][1]);
    for (const [x, y] of a.slice(1)) g.lineTo(x, y);
    g.closePath();
  }
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, TAU);
}

/** Ausgeschnittene Form: harter Schatten, Fläche, Tintenrand. shape(g) baut den Pfad. */
function cut(g, shape, fill, { ink = 3, sx = 6, sy = 8, shadow = SHADOW } = {}) {
  if (shadow) {
    g.save();
    g.translate(sx, sy);
    shape(g);
    g.fillStyle = shadow;
    g.fill();
    g.restore();
  }
  shape(g);
  g.fillStyle = fill;
  g.fill();
  if (ink) {
    g.lineWidth = ink;
    g.strokeStyle = INK;
    g.lineJoin = 'round';
    g.stroke();
  }
}

function star(g, x, y, r, n = 5, inner = 0.48, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Papierstruktur: kleines Kachelmuster mit Fasern/Sprenkeln (einmal erzeugt, dann wiederholt). */
let grainTile = null;
function grain(g) {
  if (!grainTile && typeof document !== 'undefined') {
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 96;
    const t = grainTile.getContext('2d');
    const rnd = seeded(5);
    for (let i = 0; i < 180; i++) {
      t.fillStyle = rnd() < 0.5 ? 'rgba(255, 244, 220, 0.06)' : 'rgba(10, 8, 30, 0.08)';
      t.fillRect(rnd() * 96, rnd() * 96, 1 + rnd() * 3, 1 + rnd() * 1.5);
    }
  }
  return grainTile ? g.createPattern(grainTile, 'repeat') : null;
}

/** Ruhige Randzone unten mittig für das Bahnschild (.golf-label in tv.css): Bildschirm-px, ohne Requisiten. */
export const LABEL_ZONE = { w: 960, h: 96 };
const BACKDROP_WASH = 'rgba(14, 11, 34, 0.24)';

/** Umriss aller Banden, Bumper und Portale (Spielfeld-Koordinaten, ohne Fahne). */
export function courseBounds(c) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, r = 0) => {
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  };
  for (const w of c.walls) for (const [x, y] of w.points ?? w) add(x, y, 14);
  for (const b of c.bumpers ?? []) add(b.x, b.y, b.r);
  for (const p of c.portals ?? []) { add(...p.a, PORTAL_R); add(...p.b, PORTAL_R); }
  return { x0, y0, x1, y1 };
}

// ---------- Ansicht: Spielfeld in die Bühne einpassen ----------
/**
 * Maßstab und Versatz, damit die Bahn (nicht das ganze 1600 × 900-Feld) die Bühne W × H füllt.
 * @returns {{s:number, ox:number, oy:number, W:number, H:number}}
 */
export function fitView(c, W, H, { top = 28, bottom = 78, side = 56, maxS = 1.5 } = {}) {
  const cb = courseBounds(c);
  const x0 = Math.min(cb.x0, c.hole[0]);
  const y0 = Math.min(cb.y0, c.hole[1] - 70); // Fahne
  const x1 = Math.max(cb.x1, c.hole[0]);
  const y1 = Math.max(cb.y1, c.hole[1] - 70);
  const bw = x1 - x0;
  const bh = y1 - y0;
  const s = Math.min((W - 2 * side) / bw, (H - top - bottom) / bh, maxS);
  return { s, ox: (W - bw * s) / 2 - x0 * s, oy: top + (H - top - bottom - bh * s) / 2 - y0 * s, W, H };
}

// ---------- Statische Ebene: Kulisse ----------
// Je Welt: Boden, Bodenmuster und Requisiten von oben. season = Winter-/Silvesterfassung.
const GROUND = [
  ['#1E3A32', '#2A3552'], // Garten bei Nacht / Schneegarten
  ['#3A3352', '#38345A'], // Dorfplatz / Winterdorf
  ['#22507E', '#294A72'], // Bergsee (Sommer / Winter)
  ['#24223A', '#22223F'], // Stadt bei Nacht
  ['#3E2620', '#3A2420'], // Weinkeller / Sektkeller
  ['#34374A', '#33354A'], // Werkstatt / Feuerwerksfabrik
];
const KINDS = [
  [['crown', 5], ['flowers', 3], ['lantern', 2], ['stone', 2]],
  [['house', 6], ['table', 2], ['lantern', 2]],
  [['rock', 4], ['pine', 4], ['lily', 3]],
  [['roof', 6], ['tree', 3]],
  [['barrel', 4], ['rack', 4], ['candle', 2]],
  [['crate', 4], ['bench', 3], ['reel', 3]],
];
const KINDS_SEASON = {
  0: [['crown', 5], ['snowman', 2], ['drift', 3], ['lantern', 2]],
  1: [['house', 6], ['xmastree', 2], ['lantern', 2]],
  2: [['rock', 4], ['pine', 4], ['floe', 3]],
  3: [['roof', 6], ['tree', 2], ['paperstar', 2]],
  4: [['barrel', 4], ['rack', 4], ['candle', 2]],
  5: [['crate', 3], ['rocketbox', 4], ['reel', 2], ['paperstar', 2]],
};
const SIZE = { crown: [42, 76], flowers: [30, 44], lantern: [40, 52], stone: [18, 28], house: [64, 92], table: [56, 76], rock: [26, 50], pine: [26, 46], lily: [18, 30], roof: [72, 110], tree: [26, 40], barrel: [30, 42], rack: [52, 72], candle: [26, 34], crate: [28, 44], bench: [60, 84], reel: [26, 38], snowman: [26, 34], drift: [40, 70], xmastree: [34, 50], floe: [30, 56], paperstar: [14, 22], rocketbox: [30, 42] };

/**
 * Kulisse über die ganze Bühne (Bildschirm-Koordinaten W × H), um die Bahn herum aufgefüllt.
 * @returns {{world:number, indoor:boolean, snow:boolean}}
 */
export function paintBackdrop(g, c, holeNo, view, { season = false } = {}) {
  const { W, H, s, ox, oy } = view;
  const world = c.world ?? 0;
  const rnd = seeded(holeNo * 31 + world * 7 + 3);
  g.fillStyle = GROUND[world][season ? 1 : 0];
  g.fillRect(0, 0, W, H);
  paintFloor(g, world, season, W, H, rnd);
  const pat = grain(g);
  if (pat) {
    g.fillStyle = pat;
    g.fillRect(0, 0, W, H);
  }

  // Requisiten: nur dort, wo keine Bahn liegt (Spielfeld-Koordinaten prüfen). Zwischen getrennten Räumen
  // und hinter dem Bahnschild (unten mittig) bleibt der Boden leer – dort sähe ein Fass oder Stein wie ein
  // Hindernis auf der Bahn aus bzw. machte die ruhige Randzone unruhig.
  const areas = courseAreas(c);
  const segs = wallSegments(c);
  const hull = c.rooms ? courseBounds(c) : null;
  const free = (x, y, r) => {
    if (y + r > H - LABEL_ZONE.h && Math.abs(x - W / 2) < LABEL_ZONE.w / 2 + r) return false;
    const fx = (x - ox) / s;
    const fy = (y - oy) / s;
    const R = (r + 34) / s;
    if (hull && fx > hull.x0 - R && fx < hull.x1 + R && fy > hull.y0 - R && fy < hull.y1 + R) return false;
    if (areas.some((a) => inPoly(fx, fy, a))) return false;
    if (segs.some(([a, b]) => segDist(fx, fy, a, b) < R)) return false;
    for (const p of c.portals ?? []) for (const q of [p.a, p.b]) if (Math.hypot(fx - q[0], fy - q[1]) < R + PORTAL_R) return false;
    return true;
  };
  const kinds = season ? KINDS_SEASON[world] : KINDS[world];
  const total = kinds.reduce((sum, [, w]) => sum + w, 0);
  const pick = () => {
    let r = rnd() * total;
    for (const [k, w] of kinds) if ((r -= w) < 0) return k;
    return kinds[0][0];
  };
  const items = (c.decor ?? []).map((d) => ({ kind: kinds[0][0], x: d.x * s + ox, y: d.y * s + oy, r: SIZE[kinds[0][0]][1] * 0.8 }))
    .filter((it) => free(it.x, it.y, it.r * 0.5));
  for (let i = 0; i < 900 && items.length < 34; i++) {
    const kind = pick();
    const [a, b] = SIZE[kind];
    const r = a + rnd() * (b - a);
    const x = -r * 0.3 + rnd() * (W + r * 0.6);
    const y = -r * 0.3 + rnd() * (H + r * 0.6);
    if (!free(x, y, r)) continue;
    if (items.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 14)) continue;
    items.push({ kind, x, y, r, rot: (rnd() - 0.5) * 0.5, v: rnd() });
  }
  items.sort((p, q) => p.y - q.y);
  for (const it of items) PROPS[it.kind]?.(g, it, season, rnd);
  // Kulisse eine Stufe zurücknehmen (flache Lasur, einmal pro Bahn): Requisiten lesen sich als Hintergrund,
  // die Bahn als Hauptfläche – kein Stein und kein Fass wirkt wie ein Hindernis.
  g.fillStyle = BACKDROP_WASH;
  g.fillRect(0, 0, W, H);

  // Silvester-Schicht: Papier-Wimpel am oberen Bühnenrand (Ganzjahr nur beim Dorffest)
  if (season || world === 1) bunting(g, W, season, rnd);
  return { world, indoor: world >= 4, snow: season && world <= 2 };
}

function paintFloor(g, world, season, W, H, rnd) {
  g.save();
  if (world === 1) {
    // Kopfsteinpflaster
    for (let y = 0, row = 0; y < H; y += 30, row++) {
      for (let x = (row % 2) * -17; x < W; x += 34) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(255, 244, 220, 0.05)' : 'rgba(10, 8, 30, 0.12)';
        roundRect(g, x + 2, y + 2, 30, 26, 7);
        g.fill();
      }
    }
  } else if (world === 2) {
    // Wellen
    g.strokeStyle = season ? 'rgba(220, 235, 255, 0.18)' : 'rgba(140, 200, 240, 0.25)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      g.beginPath();
      g.arc(x, y, 14, Math.PI * 1.15, Math.PI * 1.85);
      g.arc(x + 26, y, 14, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    }
  } else if (world === 3) {
    // Straßen mit Markierung
    g.fillStyle = 'rgba(10, 8, 30, 0.35)';
    for (const y of [H * 0.12, H * 0.9]) g.fillRect(0, y - 44, W, 88);
    g.strokeStyle = 'rgba(255, 244, 220, 0.45)';
    g.lineWidth = 6;
    g.setLineDash([44, 36]);
    for (const y of [H * 0.12, H * 0.9]) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    g.setLineDash([]);
  } else if (world === 4) {
    // Ziegelboden
    g.strokeStyle = 'rgba(20, 10, 8, 0.45)';
    g.lineWidth = 3;
    for (let y = 0, row = 0; y < H; y += 34, row++) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      for (let x = (row % 2) * 40; x < W; x += 80) {
        g.moveTo(x, y);
        g.lineTo(x, y + 34);
      }
      g.stroke();
    }
  } else if (world === 5) {
    // Betonplatten + Warnstreifen
    g.strokeStyle = 'rgba(10, 8, 30, 0.3)';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x < W; x += 180) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = 0; y < H; y += 180) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    for (const y of [10, H - 34]) {
      for (let x = -40; x < W; x += 48) {
        g.fillStyle = '#FFD23F';
        path(g, [[x, y], [x + 24, y], [x + 48, y + 24], [x + 24, y + 24]], true);
        g.fill();
      }
    }
  } else if (season) {
    // Schneegarten: Schneeflecken
    for (let i = 0; i < 26; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      g.fillStyle = 'rgba(235, 242, 255, 0.10)';
      g.beginPath();
      g.ellipse(x, y, 40 + rnd() * 80, 24 + rnd() * 40, rnd() * 3, 0, TAU);
      g.fill();
    }
  } else {
    // Rasen außen: dunklere Grasbüschel
    g.strokeStyle = 'rgba(80, 160, 100, 0.25)';
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < 260; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      g.moveTo(x, y); g.lineTo(x - 4, y - 9);
      g.moveTo(x + 4, y); g.lineTo(x + 6, y - 10);
    }
    g.stroke();
  }
  g.restore();
}

function bunting(g, W, season, rnd) {
  const colors = season ? ['#F2C14E', PAPER, '#16224F', '#F2C14E', '#E8473F'] : ['#FF7A3D', '#FFD23F', '#2ED3E6', '#FF5FA2', '#B38CFF', '#3FBF7F'];
  g.save();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-10, 6);
  g.quadraticCurveTo(W / 4, 30, W / 2, 6);
  g.quadraticCurveTo((3 * W) / 4, 30, W + 10, 6);
  g.stroke();
  const y = (x) => {
    const half = x < W / 2 ? x / (W / 2) : (x - W / 2) / (W / 2);
    return 6 + 24 * 4 * half * (1 - half) * 0.98;
  };
  for (let x = 30, i = 0; x < W - 20; x += 64, i++) {
    const y0 = y(x);
    const flag = (gg) => path(gg, [[x - 17, y0], [x + 17, y0 + 1], [x, y0 + 34]], true);
    cut(g, flag, colors[i % colors.length], { ink: 2.5, sx: 4, sy: 5 });
    if (season && i % 2) {
      g.fillStyle = '#F2C14E';
      star(g, x, y0 + 12, 6);
      g.fill();
    }
  }
  g.restore();
}

// Requisiten (von oben gesehen). it: {x, y, r, rot, v}
const PROPS = {
  crown(g, it, season) {
    const { x, y, r } = it;
    const shape = (gg) => {
      gg.beginPath();
      gg.arc(x, y, r, 0, TAU);
      gg.moveTo(x + r * 0.55 + r * 0.55, y - r * 0.35);
      gg.arc(x + r * 0.55, y - r * 0.35, r * 0.55, 0, TAU);
    };
    cut(g, shape, it.v < 0.5 ? '#2F6B45' : '#2A5E3E', { sx: 10, sy: 14 });
    g.save();
    shape(g);
    g.clip();
    g.fillStyle = '#3C8455';
    circle(g, x - r * 0.25, y - r * 0.3, r * 0.6);
    g.fill();
    if (season) {
      g.fillStyle = '#F4F7FF';
      circle(g, x - r * 0.35, y - r * 0.45, r * 0.62);
      g.fill();
    }
    g.restore();
    shape(g);
    g.lineWidth = 3;
    g.strokeStyle = INK;
    g.stroke();
  },
  flowers(g, it, _s, rnd) {
    const { x, y, r } = it;
    cut(g, (gg) => { gg.beginPath(); gg.ellipse(x, y, r, r * 0.75, it.rot, 0, TAU); }, '#24583C');
    const cols = ['#FF7A3D', '#FFD23F', '#FF5FA2', PAPER, '#B38CFF'];
    for (let i = 0; i < 7; i++) {
      const a = rnd() * TAU;
      const d = rnd() * r * 0.6;
      const fx = x + Math.cos(a) * d;
      const fy = y + Math.sin(a) * d * 0.75;
      cut(g, (gg) => star(gg, fx, fy, 8, 5, 0.55), cols[i % cols.length], { ink: 2, sx: 2, sy: 3 });
      g.fillStyle = INK;
      circle(g, fx, fy, 2);
      g.fill();
    }
  },
  lantern(g, it) {
    // Papierlaterne: runder Bauch mit Rippen, dunkle Kappen – ohne Leuchtschleier
    const { x, y } = it;
    cut(g, (gg) => { gg.beginPath(); gg.ellipse(x, y, 15, 13, 0, 0, TAU); }, '#FFD23F', { sx: 4, sy: 5 });
    g.strokeStyle = '#E0A320';
    g.lineWidth = 2;
    for (const dx of [-6, 0, 6]) {
      g.beginPath();
      g.moveTo(x + dx, y - 11);
      g.quadraticCurveTo(x + dx * 1.5, y, x + dx, y + 11);
      g.stroke();
    }
    cut(g, (gg) => roundRect(gg, x - 8, y - 17, 16, 6, 2), INK, { ink: 0, shadow: null });
    cut(g, (gg) => roundRect(gg, x - 8, y + 11, 16, 6, 2), INK, { ink: 0, shadow: null });
  },
  stone(g, it) {
    cut(g, (gg) => { gg.beginPath(); gg.ellipse(it.x, it.y, it.r, it.r * 0.7, it.rot, 0, TAU); }, '#8A86A8', { sx: 4, sy: 5 });
  },
  house(g, it, season) {
    const { x, y, r } = it;
    const w = r * 2;
    const h = r * 1.4;
    g.save();
    g.translate(x, y);
    g.rotate(it.rot * 0.3);
    const roof = (gg) => roundRect(gg, -w / 2, -h / 2, w, h, 4);
    cut(g, roof, season ? '#A8452E' : (it.v < 0.5 ? '#C4573A' : '#B06A3A'), { sx: 10, sy: 14 });
    if (season) {
      g.fillStyle = '#F4F7FF';
      g.fillRect(-w / 2 + 8, -h / 2 + 8, w - 16, h / 2 - 8);
      g.fillStyle = '#D5DFF0';
      g.fillRect(-w / 2 + 8, 0, w - 16, h / 2 - 8);
    } else {
      g.fillStyle = 'rgba(10, 8, 30, 0.18)';
      g.fillRect(-w / 2 + 2, 0, w - 4, h / 2 - 2);
      g.strokeStyle = 'rgba(10, 8, 30, 0.25)';
      g.lineWidth = 2;
      g.beginPath();
      for (let k = -w / 2 + 14; k < w / 2; k += 14) { g.moveTo(k, -h / 2 + 3); g.lineTo(k, h / 2 - 3); }
      g.stroke();
    }
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-w / 2, 0);
    g.lineTo(w / 2, 0);
    g.stroke();
    cut(g, (gg) => gg.rect(w * 0.18, -h * 0.36, 18, 18), '#7A4A3A', { sx: 4, sy: 5 });
    g.restore();
  },
  table(g, it) {
    const { x, y, r } = it;
    g.save();
    g.translate(x, y);
    g.rotate(it.rot);
    cut(g, (gg) => roundRect(gg, -r, -18, r * 2, 36, 4), '#C98B4E', { sx: 6, sy: 8 });
    for (let k = -r + 16; k < r - 8; k += 28) {
      cut(g, (gg) => circle(gg, k, -2, 8), PAPER, { ink: 2, shadow: null });
    }
    g.restore();
  },
  rock(g, it, season, rnd) {
    const { x, y, r } = it;
    const pts = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * TAU + rnd() * 0.4;
      const d = r * (0.75 + rnd() * 0.3);
      return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    });
    cut(g, (gg) => path(gg, pts, true), '#7C7F99', { sx: 8, sy: 11 });
    g.fillStyle = season ? '#F4F7FF' : '#9A9CB5';
    path(g, [pts[3], pts[4], pts[5], [x, y]], true);
    g.fill();
  },
  pine(g, it, season) {
    const { x, y, r } = it;
    cut(g, (gg) => star(gg, x, y, r, 8, 0.62), '#24573F', { sx: 8, sy: 11 });
    g.fillStyle = '#2F6B4C';
    star(g, x, y, r * 0.6, 8, 0.6, 0.2);
    g.fill();
    if (season) {
      g.fillStyle = '#F4F7FF';
      star(g, x, y, r * 0.32, 8, 0.55);
      g.fill();
    }
  },
  lily(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => {
      gg.beginPath();
      gg.moveTo(x, y);
      gg.arc(x, y, r, it.rot + 0.35, it.rot + TAU - 0.35);
      gg.closePath();
    }, '#3F9A5E', { sx: 4, sy: 5 });
    if (it.v < 0.5) cut(g, (gg) => star(gg, x - r * 0.2, y, 8, 6, 0.5), '#FF8FBF', { ink: 2, shadow: null });
  },
  roof(g, it, season) {
    const { x, y, r } = it;
    const w = r * 2.1;
    const h = r * 1.4;
    g.save();
    g.translate(x, y);
    const top = (gg) => gg.rect(-w / 2, -h / 2, w, h);
    cut(g, top, it.v < 0.5 ? '#34304F' : '#3D3858', { sx: 12, sy: 16 });
    g.strokeStyle = 'rgba(10, 8, 30, 0.5)';
    g.lineWidth = 3;
    g.strokeRect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20);
    if (season) {
      g.strokeStyle = '#F4F7FF';
      g.lineWidth = 7;
      g.strokeRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
    }
    const n = 2 + Math.floor(it.v * 3);
    for (let k = 0; k < n; k++) {
      cut(g, (gg) => gg.rect(-w / 2 + 22 + k * 34, -h / 2 + 22, 22, 16), '#FFD23F', { ink: 2, sx: 3, sy: 4 });
    }
    cut(g, (gg) => gg.rect(w / 2 - 50, h / 2 - 44, 30, 26), '#8A86A8', { ink: 2, sx: 4, sy: 5 });
    g.restore();
  },
  tree(g, it, season) {
    PROPS.crown(g, { ...it, r: it.r }, season);
  },
  barrel(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => circle(gg, x, y, r), '#8A5A32', { sx: 8, sy: 10 });
    g.strokeStyle = '#4A2E1A';
    g.lineWidth = 3;
    circle(g, x, y, r * 0.78);
    g.stroke();
    g.beginPath();
    g.moveTo(x - r * 0.7, y - r * 0.25); g.lineTo(x + r * 0.7, y - r * 0.25);
    g.moveTo(x - r * 0.7, y + r * 0.25); g.lineTo(x + r * 0.7, y + r * 0.25);
    g.stroke();
    g.fillStyle = INK;
    circle(g, x + r * 0.3, y, 3);
    g.fill();
  },
  rack(g, it, season) {
    const { x, y, r } = it;
    const w = r * 2;
    const h = r * 1.1;
    cut(g, (gg) => gg.rect(x - w / 2, y - h / 2, w, h), '#5A3A26', { sx: 8, sy: 10 });
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < Math.floor(w / 22); col++) {
        const bx = x - w / 2 + 13 + col * 22;
        const by = y - h / 2 + 12 + row * (h - 24) / 2;
        g.fillStyle = (row + col) % 3 ? '#1F4A30' : '#4A1F2A';
        circle(g, bx, by, 8.5);
        g.fill();
        g.fillStyle = season ? '#F2C14E' : '#7A2A35';
        circle(g, bx, by, 4);
        g.fill();
      }
    }
  },
  candle(g, it) {
    const { x, y } = it;
    cut(g, (gg) => circle(gg, x, y, 11), PAPER, { sx: 4, sy: 5 });
    cut(g, (gg) => star(gg, x, y, 6, 4, 0.45), '#FFB020', { ink: 2, shadow: null });
  },
  crate(g, it) {
    const { x, y, r } = it;
    g.save();
    g.translate(x, y);
    g.rotate(it.rot);
    cut(g, (gg) => gg.rect(-r, -r, r * 2, r * 2), '#C98B4E', { sx: 8, sy: 10 });
    g.strokeStyle = '#8A5A32';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-r + 6, -r + 6); g.lineTo(r - 6, r - 6);
    g.moveTo(r - 6, -r + 6); g.lineTo(-r + 6, r - 6);
    g.stroke();
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.strokeRect(-r + 6, -r + 6, r * 2 - 12, r * 2 - 12);
    g.restore();
  },
  bench(g, it) {
    const { x, y, r } = it;
    g.save();
    g.translate(x, y);
    g.rotate(it.rot * 0.4);
    cut(g, (gg) => gg.rect(-r, -24, r * 2, 48), '#A8743F', { sx: 8, sy: 10 });
    cut(g, (gg) => roundRect(gg, -r + 14, -10, 44, 12, 5), '#8A8FA8', { ink: 2, sx: 3, sy: 4 }); // Schraubenschlüssel
    cut(g, (gg) => circle(gg, -r + 64, -4, 7), '#8A8FA8', { ink: 2, sx: 3, sy: 4 });
    cut(g, (gg) => gg.rect(r - 54, -14, 18, 28), '#E8473F', { ink: 2, sx: 3, sy: 4 }); // Hammerkopf
    cut(g, (gg) => gg.rect(r - 40, -4, 30, 8), '#C98B4E', { ink: 2, sx: 3, sy: 4 });
    g.restore();
  },
  reel(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => circle(gg, x, y, r), '#C98B4E', { sx: 7, sy: 9 });
    g.strokeStyle = '#2E7D4F';
    g.lineWidth = 5;
    for (const k of [0.72, 0.52]) {
      circle(g, x, y, r * k);
      g.stroke();
    }
    cut(g, (gg) => circle(gg, x, y, r * 0.22), '#5A3A26', { ink: 2, shadow: null });
  },
  snowman(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => circle(gg, x, y, r), '#F4F7FF', { sx: 7, sy: 9 });
    cut(g, (gg) => circle(gg, x, y, r * 0.62), '#F4F7FF', { shadow: null });
    cut(g, (gg) => circle(gg, x, y, r * 0.34), INK, { shadow: null });
    cut(g, (gg) => path(gg, [[x + r * 0.3, y - 3], [x + r * 0.95, y], [x + r * 0.3, y + 3]], true), '#FF7A3D', { ink: 2, shadow: null });
  },
  drift(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => {
      gg.beginPath();
      gg.ellipse(x, y, r, r * 0.55, it.rot, 0, TAU);
      gg.moveTo(x + r * 0.9, y - r * 0.2);
      gg.ellipse(x + r * 0.45, y - r * 0.2, r * 0.45, r * 0.32, it.rot, 0, TAU);
    }, '#E8EEFA', { sx: 6, sy: 8 });
  },
  xmastree(g, it) {
    const { x, y, r } = it;
    cut(g, (gg) => star(gg, x, y, r, 7, 0.6), '#24573F', { sx: 8, sy: 11 });
    const cols = ['#E8473F', '#F2C14E', PAPER];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      g.fillStyle = cols[i % 3];
      circle(g, x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, 4.5);
      g.fill();
    }
    cut(g, (gg) => star(gg, x, y, r * 0.32), '#F2C14E', { ink: 2, shadow: null });
  },
  floe(g, it, _s, rnd) {
    const { x, y, r } = it;
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * TAU + rnd() * 0.5;
      const d = r * (0.7 + rnd() * 0.35);
      return [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7];
    });
    cut(g, (gg) => path(gg, pts, true), '#DDEBFA', { sx: 5, sy: 6 });
  },
  paperstar(g, it) {
    cut(g, (gg) => star(gg, it.x, it.y, it.r, 5, 0.48, it.rot - Math.PI / 2), '#F2C14E', { ink: 2.5, sx: 4, sy: 5 });
  },
  rocketbox(g, it) {
    const { x, y, r } = it;
    g.save();
    g.translate(x, y);
    g.rotate(it.rot);
    cut(g, (gg) => gg.rect(-r, -r * 0.8, r * 2, r * 1.6), '#E8473F', { sx: 8, sy: 10 });
    for (let k = -1; k <= 1; k++) cut(g, (gg) => circle(gg, k * r * 0.6, 0, r * 0.24), '#16224F', { ink: 2, shadow: null });
    cut(g, (gg) => star(gg, 0, -r * 0.55, 7), '#F2C14E', { ink: 2, shadow: null });
    g.restore();
  },
};

// ---------- Statische Ebene: die Bahn (Spielfeld-Koordinaten) ----------
/**
 * Bahn in Spielfeld-Koordinaten: Schatten, Filz-Rasen, Zonen, Abschlag, Loch, Banden, Hindernisse.
 * @param {{season?:boolean, u?:number}} [o] u = Spielfeld-Einheiten je Bildschirm-Pixel
 * @returns {{world:number, indoor:boolean}}
 */
export function paintCourse(g, c, holeNo, { season = false, u = 1 } = {}) {
  const rnd = seeded(holeNo * 31 + 7);
  const areas = courseAreas(c);
  const world = c.world ?? 0;
  // harter Schatten der ganzen Anlage
  g.save();
  g.translate(12 * u, 16 * u);
  areaPath(g, areas);
  g.fillStyle = SHADOW;
  g.fill();
  g.restore();

  // Filz-Rasen mit Mähstreifen
  g.save();
  areaPath(g, areas);
  g.clip();
  g.fillStyle = '#2F8F5B';
  g.fillRect(0, 0, FIELD.w, FIELD.h);
  g.fillStyle = '#2A8352';
  for (let x = 0; x < FIELD.w; x += 160) g.fillRect(x + 80, 0, 80, FIELD.h);
  const pat = grain(g);
  if (pat) {
    g.fillStyle = pat;
    g.fillRect(0, 0, FIELD.w, FIELD.h);
  }
  for (const z of c.zones ?? []) paintZone(g, z, rnd, season, u);
  for (const d of c.decks ?? []) paintDeck(g, d, u);
  // Kontaktschatten an den Banden (hart, einmalig)
  g.strokeStyle = 'rgba(8, 30, 18, 0.32)';
  g.lineJoin = 'round';
  g.lineWidth = 36 * u;
  for (const w of c.walls) {
    path(g, w.points ?? w, w.closed ?? false);
    g.stroke();
  }
  g.restore();

  paintTee(g, c, u);
  paintCup(g, c.hole, u);
  // Schatten des Fahnenmasts
  g.strokeStyle = 'rgba(12, 10, 32, 0.4)';
  g.lineWidth = 6 * u;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(c.hole[0] + 3 * u, c.hole[1] + 2 * u);
  g.lineTo(c.hole[0] + 50 * u, c.hole[1] + 34 * u);
  g.stroke();

  for (const w of c.rooms ? [] : c.walls.slice(1)) if (w.closed) paintBlock(g, w.points, u);
  for (const m of c.movers ?? []) paintMoverTrack(g, m, u);
  for (const [i, p] of (c.portals ?? []).entries()) for (const q of [p.a, p.b]) paintPortalBase(g, q, p.r ?? PORTAL_R, PORTAL_COLORS[i % PORTAL_COLORS.length], season, u);
  paintWalls(g, c, u);
  for (const b of c.bumpers ?? []) paintBumper(g, b, season, u);
  return { world, indoor: world >= 4 };
}

function paintZone(g, z, rnd, season, u) {
  const b = bounds(z.poly);
  g.save();
  path(g, z.poly, true);
  if (z.type === 'ice') {
    if (season) {
      g.fillStyle = '#CFE8F6';
      g.fill();
      g.clip();
      g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      g.lineWidth = 3 * u;
      g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i < 9; i++) {
        let x = b.x0 + rnd() * (b.x1 - b.x0);
        let y = b.y0 + rnd() * (b.y1 - b.y0);
        g.moveTo(x, y);
        for (let k = 0; k < 3; k++) { x += (rnd() - 0.5) * 70; y += (rnd() - 0.5) * 70; g.lineTo(x, y); }
      }
      g.stroke();
      g.fillStyle = 'rgba(120, 180, 220, 0.25)';
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.ellipse(b.x0 + rnd() * (b.x1 - b.x0), b.y0 + rnd() * (b.y1 - b.y0), 60, 14, -0.5, 0, TAU);
        g.fill();
      }
    } else {
      // Ganzjahr: spiegelglatte Fliesen
      g.fillStyle = '#D6DCEB';
      g.fill();
      g.clip();
      g.strokeStyle = '#AEB6CE';
      g.lineWidth = 3 * u;
      g.beginPath();
      for (let x = Math.floor(b.x0 / 48) * 48; x < b.x1; x += 48) { g.moveTo(x, b.y0); g.lineTo(x, b.y1); }
      for (let y = Math.floor(b.y0 / 48) * 48; y < b.y1; y += 48) { g.moveTo(b.x0, y); g.lineTo(b.x1, y); }
      g.stroke();
      g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      g.lineWidth = 4 * u;
      g.beginPath();
      for (let x = Math.floor(b.x0 / 48) * 48; x < b.x1; x += 96) {
        for (let y = Math.floor(b.y0 / 48) * 48; y < b.y1; y += 96) { g.moveTo(x + 10, y + 24); g.lineTo(x + 24, y + 10); }
      }
      g.stroke();
    }
  } else if (z.type === 'snow') {
    if (season) {
      g.fillStyle = '#F4F7FF';
      g.fill();
      g.clip();
      g.fillStyle = '#DCE5F5';
      for (let i = 0; i < 40; i++) {
        circle(g, b.x0 + rnd() * (b.x1 - b.x0), b.y0 + rnd() * (b.y1 - b.y0), 4 + rnd() * 7);
        g.fill();
      }
    } else {
      // Ganzjahr: Sandbunker mit Rechenspuren
      g.fillStyle = '#E8C87A';
      g.fill();
      g.clip();
      g.strokeStyle = 'rgba(150, 110, 50, 0.45)';
      g.lineWidth = 3 * u;
      g.beginPath();
      for (let y = b.y0 + 10; y < b.y1; y += 16) {
        g.moveTo(b.x0, y);
        for (let x = b.x0; x < b.x1; x += 20) g.lineTo(x + 20, y + Math.sin(x / 30) * 4);
      }
      g.stroke();
    }
  } else if (z.type === 'water') {
    g.fillStyle = '#3A8ED8';
    g.fill();
    g.clip();
    g.strokeStyle = '#7FC0F2';
    g.lineWidth = 4 * u;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < Math.max(3, ((b.x1 - b.x0) * (b.y1 - b.y0)) / 5000); i++) {
      const x = b.x0 + rnd() * (b.x1 - b.x0);
      const y = b.y0 + rnd() * (b.y1 - b.y0);
      g.moveTo(x - 14, y);
      g.quadraticCurveTo(x - 7, y - 7, x, y);
      g.quadraticCurveTo(x + 7, y + 7, x + 14, y);
    }
    g.stroke();
    path(g, z.poly, true);
    g.strokeStyle = '#1F5E9E';
    g.lineWidth = 12 * u;
    g.stroke();
  } else if (z.type === 'boost' && z.look === 'slope') {
    // Gefälle: dunklere Bahn mit Pfeilen bergab
    g.fillStyle = 'rgba(8, 30, 18, 0.22)';
    g.fill();
    g.clip();
    chevrons(g, z, b, 'rgba(255, 244, 220, 0.55)', 110, u);
  } else if (z.type === 'boost') {
    g.fillStyle = '#FFD23F';
    g.fill();
    g.clip();
    chevrons(g, z, b, INK, 70, u);
  } else if (z.type === 'belt') {
    g.fillStyle = '#3A3D4A';
    g.fill();
    g.clip();
    const [dx, dy] = z.dir;
    g.strokeStyle = '#8A8FA8';
    g.lineWidth = 8 * u;
    g.beginPath();
    if (dx) { g.moveTo(b.x0, b.y0 + 4 * u); g.lineTo(b.x1, b.y0 + 4 * u); g.moveTo(b.x0, b.y1 - 4 * u); g.lineTo(b.x1, b.y1 - 4 * u); }
    if (dy) { g.moveTo(b.x0 + 4 * u, b.y0); g.lineTo(b.x0 + 4 * u, b.y1); g.moveTo(b.x1 - 4 * u, b.y0); g.lineTo(b.x1 - 4 * u, b.y1); }
    g.stroke();
  } else if (z.type === 'wind') {
    g.fillStyle = 'rgba(255, 244, 220, 0.12)';
    g.fill();
    g.clip();
    // Ventilator am Rand, aus dem der Wind kommt
    const [dx, dy] = z.dir;
    const fx = dx ? (dx > 0 ? b.x0 : b.x1) : (b.x0 + b.x1) / 2;
    const fy = dy ? (dy > 0 ? b.y0 : b.y1) : (b.y0 + b.y1) / 2;
    cut(g, (gg) => circle(gg, fx, fy, 36), '#8A8FA8', { ink: 3 * u, shadow: null });
    g.fillStyle = PAPER;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      g.beginPath();
      g.ellipse(fx + Math.cos(a) * 16, fy + Math.sin(a) * 16, 14, 7, a, 0, TAU);
      g.fill();
    }
  }
  g.restore();
  // Rand: Tinte
  g.save();
  path(g, z.poly, true);
  g.lineWidth = 3 * u;
  g.strokeStyle = INK;
  if (z.type === 'wind' || (z.type === 'boost' && z.look === 'slope')) g.setLineDash([14 * u, 10 * u]);
  g.stroke();
  g.restore();
}

function chevrons(g, z, b, color, step, u) {
  const [dx, dy] = z.dir;
  const n = Math.hypot(dx, dy) || 1;
  const ux = dx / n;
  const uy = dy / n;
  const a = Math.atan2(uy, ux);
  g.strokeStyle = color;
  g.lineWidth = 9 * u;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const span = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  g.beginPath();
  for (let along = -span / 2; along < span / 2; along += step) {
    for (let side = -span / 2; side < span / 2; side += step * 1.3) {
      const x = cx + ux * along - uy * side;
      const y = cy + uy * along + ux * side;
      g.moveTo(x + Math.cos(a + 2.4) * 22, y + Math.sin(a + 2.4) * 22);
      g.lineTo(x, y);
      g.lineTo(x + Math.cos(a - 2.4) * 22, y + Math.sin(a - 2.4) * 22);
    }
  }
  g.stroke();
}

function paintDeck(g, poly, u) {
  const b = bounds(poly);
  g.save();
  path(g, poly, true);
  g.fillStyle = '#B07A45';
  g.fill();
  g.clip();
  g.strokeStyle = '#6E4A28';
  g.lineWidth = 3 * u;
  g.beginPath();
  for (let x = b.x0; x < b.x1; x += 24) { g.moveTo(x, b.y0); g.lineTo(x, b.y1); }
  g.stroke();
  g.restore();
  path(g, poly, true);
  g.strokeStyle = INK;
  g.lineWidth = 3 * u;
  g.stroke();
  // Seile an den Seiten
  g.strokeStyle = '#E5D3A8';
  g.lineWidth = 4 * u;
  g.setLineDash([10 * u, 6 * u]);
  g.beginPath();
  g.moveTo(b.x0, b.y0 + 3 * u); g.lineTo(b.x1, b.y0 + 3 * u);
  g.moveTo(b.x0, b.y1 - 3 * u); g.lineTo(b.x1, b.y1 - 3 * u);
  g.stroke();
  g.setLineDash([]);
}

function paintTee(g, c, u) {
  const [x, y] = c.tee;
  cut(g, (gg) => roundRect(gg, x - 40, y - 30, 80, 60, 8), '#56B37A', { ink: 3 * u, sx: 4 * u, sy: 5 * u });
  g.strokeStyle = 'rgba(255, 244, 220, 0.7)';
  g.lineWidth = 2.5 * u;
  g.setLineDash([8 * u, 6 * u]);
  roundRect(g, x - 32, y - 22, 64, 44, 5);
  g.stroke();
  g.setLineDash([]);
}

/** Lochöffnung: Ellipse (leicht von schräg oben gesehen), Breite = Fangradius der Physik. */
export function cupRadii() {
  return [HOLE_R + 2, HOLE_R * 0.82];
}

function cupPath(g, hx, hy, grow = 0) {
  const [rx, ry] = cupRadii();
  g.beginPath();
  g.ellipse(hx, hy, rx + grow, ry + grow, 0, 0, TAU);
}

function paintCup(g, [hx, hy], u) {
  // gemähter Lochrand
  g.fillStyle = '#3AA36B';
  circle(g, hx, hy, HOLE_R + 16);
  g.fill();
  g.lineWidth = 2 * u;
  g.strokeStyle = 'rgba(8, 30, 18, 0.4)';
  g.stroke();
  const [rx, ry] = cupRadii();
  // dunkle Öffnung
  cupPath(g, hx, hy);
  g.fillStyle = '#0B0A18';
  g.fill();
  // sichtbare Innenkante: hintere Lochwand als flache, etwas hellere Sichel (oben), Boden bleibt dunkel
  g.save();
  cupPath(g, hx, hy);
  g.clip();
  g.fillStyle = CUP_WALL;
  g.beginPath();
  g.ellipse(hx, hy, rx, ry, 0, 0, TAU);
  g.ellipse(hx, hy + ry * 0.42, rx * 0.92, ry * 0.86, 0, 0, TAU, true);
  g.fill();
  g.restore();
  // Tintenrand + helle Kante des vorderen Rands (dieselbe Kante übermalt später den sinkenden Ball)
  cupPath(g, hx, hy);
  g.lineWidth = 2.5 * u;
  g.strokeStyle = INK;
  g.stroke();
  drawCupFront(g, [hx, hy], u);
}

const CUP_WALL = '#3A3656';

/** Vorderer Lochrand (untere Hälfte): heller Grasrand mit Tinte – liegt vor einem sinkenden Ball. */
export function drawCupFront(g, [hx, hy], u = 1) {
  const [rx, ry] = cupRadii();
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(hx, hy, rx + 2 * u, ry + 2 * u, 0, 0.12, Math.PI - 0.12);
  g.lineWidth = 4 * u;
  g.strokeStyle = '#7FD39C';
  g.stroke();
  g.beginPath();
  g.ellipse(hx, hy, rx, ry, 0, 0.05, Math.PI - 0.05);
  g.lineWidth = 2.5 * u;
  g.strokeStyle = INK;
  g.stroke();
}

/** Dauer des Einsinkens nach bestätigtem Treffer (s). */
export const SINK_S = 0.45;

/**
 * Ball sinkt hinter den vorderen Lochrand – nur nach dem Ereignis „sunk“ der Logik, p = 0..1 (Anteil an SINK_S).
 * Sichtbar bleibt, was oberhalb der vorderen Randkurve liegt; danach wird der vordere Rand neu darübergelegt.
 */
export function drawSinking(g, [hx, hy], color, p, { u = 1, k = 1 } = {}) {
  const [rx, ry] = cupRadii();
  const big = 400 * u;
  const q = Math.min(1, Math.max(0, p));
  g.save();
  g.beginPath();
  g.moveTo(hx - big, hy);
  g.lineTo(hx - rx, hy);
  g.ellipse(hx, hy, rx, ry, 0, Math.PI, 0, true); // untere Hälfte = vorderer Rand
  g.lineTo(hx + big, hy);
  g.lineTo(hx + big, hy - big);
  g.lineTo(hx - big, hy - big);
  g.closePath();
  g.clip();
  drawBall(g, hx, hy + q * (ry + BALL_SCREEN_R * u * 1.1), color, { u, k, scale: 1 - 0.25 * q, alpha: 1 - 0.3 * q });
  g.restore();
  drawCupFront(g, [hx, hy], u);
}

function paintBlock(g, pts, u) {
  // Innere Blöcke: Pappe/Holz mit Schraffur (Rand kommt mit paintWalls)
  cut(g, (gg) => path(gg, pts, true), '#B97A43', { ink: 0, sx: 8 * u, sy: 10 * u });
  const b = bounds(pts);
  g.save();
  path(g, pts, true);
  g.clip();
  g.strokeStyle = 'rgba(90, 50, 20, 0.35)';
  g.lineWidth = 3 * u;
  g.beginPath();
  for (let k = b.x0 - (b.y1 - b.y0); k < b.x1; k += 18) { g.moveTo(k, b.y1); g.lineTo(k + (b.y1 - b.y0), b.y0); }
  g.stroke();
  g.restore();
}

function paintWalls(g, c, u) {
  const strokeAll = () => {
    for (const w of c.walls) {
      path(g, w.points ?? w, w.closed ?? false);
      g.stroke();
    }
  };
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // harter Schatten
  g.save();
  g.translate(6 * u, 8 * u);
  g.strokeStyle = SHADOW;
  g.lineWidth = 20 * u;
  strokeAll();
  g.restore();
  // Tintenrand und Holzleiste – alle Banden in einem Zug je Schicht, damit Ecken und Stöße nahtlos verbinden
  g.strokeStyle = INK;
  g.lineWidth = 20 * u;
  strokeAll();
  g.strokeStyle = WOOD;
  g.lineWidth = 13 * u;
  strokeAll();
  // dunkle Innenkante: nur die Hälfte der Leiste, die zum Rasen zeigt (Clip auf die Spielfläche)
  g.save();
  greenPath(g, c);
  g.clip('evenodd');
  g.strokeStyle = WOOD_DARK;
  g.lineWidth = 13 * u;
  strokeAll();
  g.restore();
  g.strokeStyle = WOOD;
  g.lineWidth = 6 * u;
  strokeAll();
  // schmale helle Oberkante (Licht von links oben)
  g.save();
  g.translate(-1 * u, -1.5 * u);
  g.strokeStyle = WOOD_LIGHT;
  g.lineWidth = 2.5 * u;
  strokeAll();
  g.restore();
  // Eckverbindung: Nagel an jedem Stoß und jeder Ecke
  g.fillStyle = INK;
  for (const w of c.walls) for (const [x, y] of w.points ?? w) {
    circle(g, x, y, 2.6 * u);
    g.fill();
  }
  g.restore();
}

const WOOD = '#C98B4E';
const WOOD_DARK = '#7A4E2A';
const WOOD_LIGHT = '#F2C890';

/** Spielfläche als Pfad: Räume/Hauptfläche, innere Blöcke als Löcher (mit clip('evenodd') nutzen). */
function greenPath(g, c) {
  areaPath(g, courseAreas(c));
  if (c.rooms) return;
  for (const w of c.walls.slice(1)) {
    if (!w.closed) continue;
    const pts = w.points;
    g.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
    g.closePath();
  }
}

function paintBumper(g, b, season, u) {
  const { x, y, r } = b;
  const sh = { ink: 0, sx: 6 * u, sy: 8 * u };
  const ink = (rr = r, w = 3) => {
    g.lineWidth = w * u;
    g.strokeStyle = INK;
    circle(g, x, y, rr);
    g.stroke();
  };
  if (b.kick) {
    // Gummi-Bumper: dunkler Gummiring federt zurück
    cut(g, (gg) => circle(gg, x, y, r), '#2B2D3A', sh);
    ink();
  } else cut(g, (gg) => circle(gg, x, y, r), 'rgba(0,0,0,0)', sh);
  const ri = b.kick ? r - 6 * u : r;
  const look = b.look ?? 'star';
  if (look === 'bottle') {
    cut(g, (gg) => circle(gg, x, y, ri), '#2E7D4F', { ink: 3 * u, shadow: null });
    g.fillStyle = '#4FA36E';
    circle(g, x - ri * 0.15, y - ri * 0.15, ri * 0.58);
    g.fill();
    cut(g, (gg) => circle(gg, x, y, ri * 0.34), season ? '#F2C14E' : '#B9874F', { ink: 2.5 * u, shadow: null });
  } else if (look === 'star') {
    if (!b.kick) cut(g, (gg) => circle(gg, x, y, ri), '#2B2757', { ink: 3 * u, shadow: null });
    cut(g, (gg) => star(gg, x, y, ri * 0.92), '#FFD23F', { ink: 3 * u, shadow: null });
  } else if (look === 'clock') {
    cut(g, (gg) => circle(gg, x, y, ri), PAPER, { ink: 4 * u, shadow: null });
    g.strokeStyle = INK;
    g.lineCap = 'round';
    g.lineWidth = 3 * u;
    g.beginPath();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      g.moveTo(x + Math.cos(a) * ri * 0.72, y + Math.sin(a) * ri * 0.72);
      g.lineTo(x + Math.cos(a) * ri * 0.86, y + Math.sin(a) * ri * 0.86);
    }
    g.stroke();
    const hand = (a, l, w) => {
      g.lineWidth = w * u;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * ri * l, y + Math.sin(a) * ri * l);
      g.stroke();
    };
    // Saison: fünf vor zwölf · sonst zehn nach zehn
    hand(season ? -Math.PI / 2 - 0.05 : -Math.PI / 2 - (2 * TAU) / 12, 0.45, 5);
    hand(season ? -Math.PI / 2 - TAU / 12 : -Math.PI / 2 + (2 * TAU) / 12, 0.68, 3.5);
    g.fillStyle = '#E8473F';
    circle(g, x, y, 4 * u);
    g.fill();
  } else if (look === 'barrel') {
    cut(g, (gg) => circle(gg, x, y, ri), '#A8683A', { ink: 3 * u, shadow: null });
    g.strokeStyle = '#5A3A22';
    g.lineWidth = 3 * u;
    circle(g, x, y, ri * 0.76);
    g.stroke();
    g.beginPath();
    for (const k of [-0.3, 0, 0.3]) { g.moveTo(x - ri * 0.7, y + ri * k); g.lineTo(x + ri * 0.7, y + ri * k); }
    g.stroke();
  } else if (look === 'cork') {
    cut(g, (gg) => circle(gg, x, y, ri), '#D9A86A', { ink: 3 * u, shadow: null });
    g.fillStyle = '#A8743F';
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4;
      circle(g, x + Math.cos(a) * ri * (0.2 + (k % 3) * 0.22), y + Math.sin(a) * ri * (0.2 + (k % 3) * 0.22), 2.5 * u);
      g.fill();
    }
  } else if (look === 'cracker') {
    cut(g, (gg) => circle(gg, x, y, ri), '#E8473F', { ink: 3 * u, shadow: null });
    if (season) {
      // Böller: Goldband und Zündschnur
      g.strokeStyle = '#F2C14E';
      g.lineWidth = 5 * u;
      circle(g, x, y, ri * 0.62);
      g.stroke();
      g.strokeStyle = INK;
      g.lineWidth = 3 * u;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + ri * 0.5, y - ri * 0.8, x + ri * 0.9, y - ri * 0.9);
      g.stroke();
      cut(g, (gg) => star(gg, x + ri * 0.9, y - ri * 0.9, 7 * u, 4, 0.4), '#FFD23F', { ink: 2 * u, shadow: null });
    } else {
      // Ganzjahr: Gummipilz mit Punkten
      g.fillStyle = PAPER;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU + 0.4;
        circle(g, x + Math.cos(a) * ri * 0.55, y + Math.sin(a) * ri * 0.55, ri * 0.16);
        g.fill();
      }
      circle(g, x, y, ri * 0.18);
      g.fill();
    }
  }
}

function paintMoverTrack(g, m, u) {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(8, 30, 18, 0.22)';
  if (m.kind === 'pendulum') {
    g.lineWidth = m.r * 2;
    g.beginPath();
    const a0 = Math.PI / 2 - m.amp;
    const a1 = Math.PI / 2 + m.amp;
    g.arc(m.x, m.y, m.len, a0, a1);
    g.stroke();
    g.strokeStyle = 'rgba(255, 244, 220, 0.4)';
    g.lineWidth = 3 * u;
    g.setLineDash([10 * u, 10 * u]);
    g.beginPath();
    g.arc(m.x, m.y, m.len, a0, a1);
    g.stroke();
  } else {
    const st0 = moverState(m, 0);
    const hx = st0.seg[1][0] - st0.x;
    const hy = st0.seg[1][1] - st0.y;
    g.lineWidth = (m.w ?? 22) + 10 * u;
    g.beginPath();
    for (const k of [-1, 1]) {
      g.moveTo(m.a[0] + hx * k, m.a[1] + hy * k);
      g.lineTo(m.b[0] + hx * k, m.b[1] + hy * k);
    }
    if (m.look === 'tram') {
      g.stroke();
      // Schienen
      const n = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) || 1;
      const px = -(m.b[1] - m.a[1]) / n;
      const py = (m.b[0] - m.a[0]) / n;
      g.strokeStyle = '#8A8FA8';
      g.lineWidth = 4 * u;
      g.beginPath();
      for (const off of [-0.32, 0.32]) {
        const ox = hx * 2 * off;
        const oy = hy * 2 * off;
        g.moveTo(m.a[0] + ox - px * 60, m.a[1] + oy - py * 60);
        g.lineTo(m.b[0] + ox + px * 60, m.b[1] + oy + py * 60);
      }
    }
    g.stroke();
  }
  g.restore();
}

function paintPortalBase(g, [x, y], r, color, season, u) {
  cut(g, (gg) => circle(gg, x, y, r + 10 * u), color, { ink: 3 * u, sx: 5 * u, sy: 7 * u });
  if (season) {
    // Kamin: Backsteinring
    cut(g, (gg) => circle(gg, x, y, r + 3 * u), '#A8452E', { ink: 2.5 * u, shadow: null });
    g.strokeStyle = '#E5D3A8';
    g.lineWidth = 2 * u;
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU;
      g.moveTo(x + Math.cos(a) * (r - 4 * u), y + Math.sin(a) * (r - 4 * u));
      g.lineTo(x + Math.cos(a) * (r + 3 * u), y + Math.sin(a) * (r + 3 * u));
    }
    g.stroke();
  } else {
    // Röhre: Metallring
    cut(g, (gg) => circle(gg, x, y, r + 3 * u), '#8A8FA8', { ink: 2.5 * u, shadow: null });
    g.strokeStyle = '#C9CDE4';
    g.lineWidth = 3 * u;
    g.beginPath();
    g.arc(x, y, r - 1 * u, Math.PI * 1.1, Math.PI * 1.6);
    g.stroke();
  }
  cut(g, (gg) => circle(gg, x, y, r - 6 * u), '#0B0A18', { ink: 2 * u, shadow: null });
}

// ---------- Bewegtes ----------
/** Förderband: Rippen laufen in Bandrichtung. */
export function drawBelt(g, z, t, u = 1) {
  const b = bounds(z.poly);
  const [dx, dy] = z.dir;
  const step = 32;
  const off = (((t * z.speed) % step) + step) % step;
  g.strokeStyle = '#5A5E70';
  g.lineWidth = 6 * u;
  g.beginPath();
  if (dx) {
    for (let x = b.x0 + (dx > 0 ? off : step - off); x < b.x1; x += step) { g.moveTo(x, b.y0 + 12 * u); g.lineTo(x, b.y1 - 12 * u); }
  } else {
    for (let y = b.y0 + (dy > 0 ? off : step - off); y < b.y1; y += step) { g.moveTo(b.x0 + 12 * u, y); g.lineTo(b.x1 - 12 * u, y); }
  }
  g.stroke();
  // Pfeile in Laufrichtung (Papiergelb)
  const a = Math.atan2(dy, dx);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const len = dx ? b.x1 - b.x0 : b.y1 - b.y0;
  g.strokeStyle = '#FFD23F';
  g.lineWidth = 7 * u;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (let k = -len / 2 + 60; k < len / 2 - 30; k += 120) {
    const x = cx + Math.cos(a) * k;
    const y = cy + Math.sin(a) * k;
    g.moveTo(x + Math.cos(a + 2.4) * 18, y + Math.sin(a + 2.4) * 18);
    g.lineTo(x, y);
    g.lineTo(x + Math.cos(a - 2.4) * 18, y + Math.sin(a - 2.4) * 18);
  }
  g.stroke();
}

/** Wind: Papierstreifen ziehen in Windrichtung, Stärke = Deckkraft. */
export function drawWind(g, z, t, u = 1) {
  const b = bounds(z.poly);
  const [dx, dy] = z.dir;
  const f = windAccel(z, t) / (z.accel || 1);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  g.save();
  g.globalAlpha = 0.25 + 0.6 * f;
  g.strokeStyle = PAPER;
  g.lineWidth = 4 * u;
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < 9; i++) {
    const lane = ((i * 0.37) % 1) * 0.9 + 0.05;
    const prog = (t * (0.35 + f * 0.5) + i * 0.29) % 1;
    if (dx) {
      const x = dx > 0 ? b.x0 + prog * w : b.x1 - prog * w;
      const y = b.y0 + lane * h;
      g.moveTo(x, y);
      g.lineTo(x - dx * 46, y);
    } else {
      const x = b.x0 + lane * w;
      const y = dy > 0 ? b.y0 + prog * h : b.y1 - prog * h;
      g.moveTo(x, y);
      g.lineTo(x, y - dy * 46);
    }
  }
  g.stroke();
  g.restore();
}

/** Kamin/Röhre: kleiner Papierwirbel dreht sich in der Öffnung. */
export function drawPortal(g, x, y, r = PORTAL_R, color = PORTAL_COLORS[0], t = 0, u = 1) {
  g.strokeStyle = color;
  g.lineWidth = 4 * u;
  g.lineCap = 'round';
  g.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = t * 2.4 + (k / 3) * TAU;
    g.moveTo(x + Math.cos(a) * (r - 9 * u), y + Math.sin(a) * (r - 9 * u));
    g.arc(x, y, r - 9 * u, a, a + 1.1);
  }
  g.stroke();
}

/** Propeller: Holz-/Korkbalken mit Nabe. */
export function drawSpinner(g, s, time, u = 1, season = false) {
  const [a, b] = spinnerSegment(s, time);
  g.lineCap = 'round';
  g.save();
  g.translate(6 * u, 8 * u);
  g.strokeStyle = SHADOW;
  g.lineWidth = 20 * u;
  g.beginPath();
  g.moveTo(...a);
  g.lineTo(...b);
  g.stroke();
  g.restore();
  g.strokeStyle = INK;
  g.lineWidth = 20 * u;
  g.beginPath();
  g.moveTo(...a);
  g.lineTo(...b);
  g.stroke();
  g.strokeStyle = season ? '#D9A86A' : '#C98B4E';
  g.lineWidth = 13 * u;
  g.stroke();
  cut(g, (gg) => circle(gg, s.x, s.y, 12 * u), '#F2C14E', { ink: 3 * u, shadow: null });
}

/** Pendel (Glocke, Rakete/Abrissbirne) und Schieber (Tram, Fass, Kiste). */
export function drawMover(g, m, t, u = 1, season = false) {
  const st = moverState(m, t);
  if (st.kind === 'pendulum') {
    g.lineCap = 'round';
    g.strokeStyle = INK;
    g.lineWidth = 6 * u;
    g.beginPath();
    g.moveTo(st.px, st.py);
    g.lineTo(st.x, st.y);
    g.stroke();
    g.strokeStyle = '#E5D3A8';
    g.lineWidth = 3 * u;
    g.stroke();
    cut(g, (gg) => circle(gg, st.px, st.py, 9 * u), '#8A8FA8', { ink: 3 * u, shadow: null });
    const sh = { ink: 3 * u, sx: 8 * u, sy: 11 * u };
    if (m.look === 'bell') {
      cut(g, (gg) => circle(gg, st.x, st.y, st.r), '#F2C14E', sh);
      g.strokeStyle = '#B8862A';
      g.lineWidth = 4 * u;
      circle(g, st.x, st.y, st.r * 0.68);
      g.stroke();
      cut(g, (gg) => circle(gg, st.x + Math.sin(st.angle * 2) * st.r * 0.25, st.y, st.r * 0.25), INK, { ink: 0, shadow: null });
    } else if (m.look === 'rocket' && season) {
      cut(g, (gg) => circle(gg, st.x, st.y, st.r), '#E8473F', sh);
      g.fillStyle = PAPER;
      g.fillRect(st.x - st.r * 0.92, st.y - 5 * u, st.r * 1.84, 10 * u);
      cut(g, (gg) => star(gg, st.x, st.y, st.r * 0.42), '#F2C14E', { ink: 2.5 * u, shadow: null });
    } else {
      // Abrissbirne aus Eisen
      cut(g, (gg) => circle(gg, st.x, st.y, st.r), '#5A5E70', sh);
      g.fillStyle = '#8A8FA8';
      circle(g, st.x - st.r * 0.3, st.y - st.r * 0.3, st.r * 0.35);
      g.fill();
    }
    return;
  }
  const [[ax, ay], [bx, by]] = st.seg;
  const len = Math.hypot(bx - ax, by - ay);
  const ang = Math.atan2(by - ay, bx - ax);
  const r = st.r;
  g.save();
  g.translate(st.x, st.y);
  g.rotate(ang);
  const body = (gg) => roundRect(gg, -len / 2 - r, -r, len + 2 * r, 2 * r, Math.min(r, 10 * u));
  if (m.look === 'tram') {
    cut(g, body, '#FFD23F', { ink: 3 * u, sx: 8 * u, sy: 10 * u });
    g.fillStyle = '#2B2757';
    g.fillRect(-len / 2 - r + 10 * u, -r * 0.4, len + 2 * r - 20 * u, r * 0.8);
    g.fillStyle = '#E8473F';
    g.fillRect(-len / 2 - r + 3 * u, -r + 3 * u, 8 * u, 2 * r - 6 * u);
    g.fillRect(len / 2 + r - 11 * u, -r + 3 * u, 8 * u, 2 * r - 6 * u);
  } else if (m.look === 'barrel') {
    cut(g, body, '#A8683A', { ink: 3 * u, sx: 8 * u, sy: 10 * u });
    g.strokeStyle = '#5A3A22';
    g.lineWidth = 4 * u;
    g.beginPath();
    const roll = ((t * 60) % 22);
    for (let k = -len / 2 - r + roll; k < len / 2 + r; k += 22) { g.moveTo(k, -r + 2 * u); g.lineTo(k, r - 2 * u); }
    g.stroke();
  } else {
    cut(g, body, '#C98B4E', { ink: 3 * u, sx: 8 * u, sy: 10 * u });
    g.strokeStyle = '#8A5A32';
    g.lineWidth = 4 * u;
    g.beginPath();
    g.moveTo(-len / 2 - r + 6 * u, -r + 6 * u);
    g.lineTo(len / 2 + r - 6 * u, r - 6 * u);
    g.stroke();
  }
  g.restore();
}

/** Ringe (Platsch, Einlochen). fx: [{x,y,t0,color}] */
export function drawRipples(g, fx, t, u = 1) {
  for (const f of fx) {
    const age = t - f.t0;
    if (age < 0 || age > 1) continue;
    g.globalAlpha = 1 - age;
    g.strokeStyle = f.color;
    g.lineWidth = 6 * u * (1 - age) + 1;
    circle(g, f.x, f.y, 14 + age * 70);
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Papierfahne mit Bahnnummer, wippt leicht. */
export function drawFlag(g, [hx, hy], t, holeNo, u = 1) {
  const top = hy - 84 * u;
  g.lineCap = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 7 * u;
  g.beginPath();
  g.moveTo(hx, hy);
  g.lineTo(hx, top);
  g.stroke();
  g.strokeStyle = PAPER;
  g.lineWidth = 3 * u;
  g.stroke();
  const wob = Math.sin(t * 3) * 4 * u;
  const w = 62 * u;
  const h = 40 * u;
  const flag = (gg) => {
    gg.beginPath();
    gg.moveTo(hx + 2 * u, top);
    gg.lineTo(hx + w, top + h * 0.42 + wob);
    gg.lineTo(hx + 2 * u, top + h);
    gg.closePath();
  };
  cut(g, flag, '#E8473F', { ink: 3 * u, sx: 5 * u, sy: 6 * u });
  g.fillStyle = PAPER;
  g.font = `800 ${Math.round(24 * u)}px 'Bricolage Grotesque', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(holeNo), hx + w * 0.36, top + h * 0.47 + wob * 0.4);
  cut(g, (gg) => circle(gg, hx, top, 6 * u), '#FFD23F', { ink: 2.5 * u, shadow: null });
}

// Sprites: Ball (je Farbe) – einmal gemalt, pro Bild nur drawImage
const ballCache = new Map();
function ballSprite(color, k) {
  const key = `${color}|${k}`;
  let c = ballCache.get(key);
  if (c) return c;
  const R = BALL_SCREEN_R;
  const pad = 9;
  const size = Math.ceil((R + pad) * 2 * k);
  c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.scale(k, k);
  const m = R + pad;
  // kurzer Kontaktschatten: der Ball liegt auf dem Filz, er schwebt nicht
  g.fillStyle = 'rgba(12, 10, 32, 0.55)';
  g.beginPath();
  g.ellipse(m + 2.5, m + 3.5, R - 0.5, R - 2, 0, 0, TAU);
  g.fill();
  g.fillStyle = INK;
  circle(g, m, m, R);
  g.fill();
  g.fillStyle = color;
  circle(g, m, m, R - 2.5);
  g.fill();
  g.fillStyle = INK;
  circle(g, m, m, R - 6);
  g.fill();
  g.fillStyle = '#FFFDF5';
  circle(g, m, m, R - 7.5);
  g.fill();
  g.fillStyle = '#E2DCCB';
  g.beginPath();
  g.arc(m, m, R - 7.5, -0.3, Math.PI * 0.85);
  g.arc(m - 2, m - 2, R - 9, Math.PI * 0.85, -0.3, true);
  g.fill();
  g.fillStyle = 'rgba(27, 22, 48, 0.18)';
  for (const [dx, dy] of [[-3, 3], [3, -1], [1, 5], [-5, -3]]) {
    circle(g, m + dx, m + dy, 1.3);
    g.fill();
  }
  // feste helle Papierfacette oben links (dreht nicht mit – Licht kommt immer von links oben)
  g.fillStyle = '#FFFFFF';
  path(g, [[m - 9.5, m - 2], [m - 7, m - 8], [m - 1, m - 10], [m - 3.5, m - 4.5]], true);
  g.fill();
  if (ballCache.size > 40) ballCache.clear();
  ballCache.set(key, c);
  return c;
}

/**
 * Ball mit Ring in Spielerfarbe. scale < 1 beim Hineinrollen ins Loch.
 * @param {{alpha?:number, scale?:number, u?:number, k?:number}} [o]
 */
export function drawBall(g, x, y, color, { alpha = 1, scale = 1, u = 1, k = 1 } = {}) {
  const sp = ballSprite(color, k);
  const half = (sp.width / k / 2) * u * scale;
  g.globalAlpha = alpha;
  g.drawImage(sp, x - half, y - half, half * 2, half * 2);
  g.globalAlpha = 1;
}

/** Spur hinter einem rollenden Ball (Punkte in Spielerfarbe). */
export function drawTrail(g, pts, color, u = 1) {
  if (pts.length < 2) return;
  g.fillStyle = color;
  for (let i = 0; i < pts.length - 1; i += 2) {
    g.globalAlpha = (i / pts.length) * 0.6;
    circle(g, pts[i][0], pts[i][1], 4 * u + (i / pts.length) * 4 * u);
    g.fill();
  }
  g.globalAlpha = 1;
}

/**
 * Schildchen am Ball: Stiel + rundes Avatar-Fähnchen (Sprite von makeTag), beim Aktiven zusätzlich Namensschild.
 * Liegt der Ball am oberen Rand, klappt das Schild nach unten. Das Namensschild steht links vom Ball; reicht
 * dort der Platz bis minX (linker Bildrand in Feldkoordinaten) nicht, steht es rechts neben dem Fähnchen.
 */
export function drawTag(g, x, y, tag, { u = 1, k = 1, alpha = 1, name = null, flip = false, minX = -Infinity, maxX = Infinity } = {}) {
  const tw = tag ? (tag.width / k) * u : 0;
  const lay = tagLayout(x, y, { u, tw, nw: name ? (name.width / k) * u : 0, nh: name ? (name.height / k) * u : 0, flip, minX, maxX });
  const { tx, ty } = lay;
  g.globalAlpha = alpha;
  g.lineCap = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 5 * u;
  g.beginPath();
  g.moveTo(x + 8 * u, y + (flip ? 1 : -1) * 8 * u);
  g.lineTo(tx, ty);
  g.stroke();
  g.strokeStyle = PAPER;
  g.lineWidth = 2 * u;
  g.stroke();
  if (tag) g.drawImage(tag, tx - tw / 2, ty - tw / 2, tw, tw);
  if (name) g.drawImage(name, lay.nx, lay.ny, lay.nw, lay.nh);
  g.globalAlpha = 1;
}

/**
 * Lage von Fähnchen (Mitte tx/ty, Breite tw) und Namensschild (links oben nx/ny, nw × nh) an einem Ball –
 * dieselbe Rechnung für das Zeichnen und für das Freihalten (Stärketafel).
 */
export function tagLayout(x, y, { u = 1, tw = 0, nw = 0, nh = 0, flip = false, minX = -Infinity, maxX = Infinity } = {}) {
  const dir = flip ? 1 : -1;
  const tx = x + 26 * u;
  const ty = y + dir * 38 * u;
  let nx = x - nw + 6 * u;
  if (nx < minX) nx = Math.min(tx + tw / 2 + 2 * u, maxX - nw);
  return { tx, ty, tw, nx, ny: y + dir * 64 * u - nh / 2, nw, nh };
}

// ---------- Stärketafel: freier Quadrant neben dem Ball ----------
/** Größe der Stärketafel in Bildschirm-px. */
export const PLATE_W = 210;
export const PLATE_H = 54;
// Lücke zwischen Ball und Tafelecke: mehr als der pulsierende Ring am Ball (bis ~49 px)
const PLATE_GAP_X = 38;
const PLATE_GAP_Y = 40;
/** Quadranten in fester Vorzugsreihenfolge: unten (frei vom Fähnchen) vor oben. [sx, sy] */
export const PLATE_QUADS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
/** frei = Zielhilfe mindestens so weit entfernt; behalten wird ein Platz, bis die Linie deutlich hineinragt */
const PLATE_FREE = 16;
const PLATE_KEEP = -10;

/** Vorzeichenbehafteter Abstand eines Punkts zum Rechteck (negativ = innen). */
function rectDist(px, py, r) {
  const dx = Math.abs(px - r.cx) - r.w / 2;
  const dy = Math.abs(py - r.cy) - r.h / 2;
  return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
}

function rectsOverlap(a, b) {
  return Math.abs(a.cx - b.cx) * 2 < a.w + b.w && Math.abs(a.cy - b.cy) * 2 < a.h + b.h;
}

/**
 * Stärketafel neben den Ball setzen – in den Quadranten, den Zielhilfe (Pfeil, Verlängerung bis zur ersten
 * Bande), Fähnchen und Namensschild freilassen. Mit Hysterese: der bisherige Quadrant bleibt, bis die
 * Richtungslinie deutlich (PLATE_KEEP) in die Tafel hineinragt. Alles in Bildschirm-px.
 * @param {{bx:number, by:number, angle:number, reach:number, bounds:{x0:number,y0:number,x1:number,y1:number},
 *   avoid?:{cx:number,cy:number,w:number,h:number}[], prev?:number|null}} o
 * @returns {{q:number, cx:number, cy:number, w:number, h:number, clear:number}}
 */
export function placePowerPlate({ bx, by, angle, reach, bounds, avoid = [], prev = null }) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const clearance = (r) => {
    let m = Infinity;
    for (let d = 18; d <= reach; d += 6) m = Math.min(m, rectDist(bx + ca * d, by + sa * d, r));
    return m;
  };
  const spots = PLATE_QUADS.map(([qx, qy], q) => {
    const r = { cx: bx + qx * (PLATE_W / 2 + PLATE_GAP_X), cy: by + qy * (PLATE_H / 2 + PLATE_GAP_Y), w: PLATE_W, h: PLATE_H };
    const inside = r.cx - r.w / 2 >= bounds.x0 && r.cx + r.w / 2 <= bounds.x1 && r.cy - r.h / 2 >= bounds.y0 && r.cy + r.h / 2 <= bounds.y1;
    const hidden = avoid.some((a) => rectsOverlap(r, a));
    return { ...r, q, inside, hidden, clear: clearance(r) };
  });
  const keep = prev != null ? spots[prev] : null;
  if (keep && keep.inside && keep.clear >= PLATE_KEEP) return keep;
  const ok = (s) => s.inside && !s.hidden && s.clear >= PLATE_FREE;
  const good = spots.find(ok) ?? spots.find((s) => s.inside && s.clear >= PLATE_FREE);
  if (good) return good;
  // Notfall (Ball in einer Ecke, Linie überall): größter Abstand zur Linie, ins Bild geschoben
  const best = [...spots].sort((a, b) => (b.inside - a.inside) || (b.clear - a.clear))[0];
  const cx = Math.max(bounds.x0 + PLATE_W / 2, Math.min(bounds.x1 - PLATE_W / 2, best.cx));
  const cy = Math.max(bounds.y0 + PLATE_H / 2, Math.min(bounds.y1 - PLATE_H / 2, best.cy));
  return { ...best, cx, cy };
}

/**
 * Abstand vom Ball entlang der Zielrichtung bis zur ersten Bande (Spielfeld-Einheiten, Infinity ohne Treffer).
 * Nur Geometrie für die Darstellung – kein Abprall, keine Bahnvorhersage.
 */
export function firstWallDistance(c, x, y, angle) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = Infinity;
  for (const [[ax, ay], [bx, by]] of wallSegments(c)) {
    const ex = bx - ax;
    const ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * ey - (ay - y) * ex) / den;
    const s = ((ax - x) * dy - (ay - y) * dx) / den;
    if (t > 0 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best;
}

/** Avatar-Fähnchen (rund, Ring in Spielerfarbe, Tintenrand). img darf fehlen (dann Anfangsbuchstabe). */
export function makeTag(img, color, letter, k = 1, R = 21) {
  const c = document.createElement('canvas');
  const size = Math.ceil((R + 7) * 2 * k);
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.scale(k, k);
  const m = R + 5;
  g.fillStyle = SHADOW;
  circle(g, m + 3, m + 4, R);
  g.fill();
  g.fillStyle = INK;
  circle(g, m, m, R);
  g.fill();
  g.fillStyle = color;
  circle(g, m, m, R - 2.5);
  g.fill();
  g.fillStyle = PAPER;
  circle(g, m, m, R - 6);
  g.fill();
  if (img) {
    g.save();
    circle(g, m, m, R - 6);
    g.clip();
    g.drawImage(img, m - (R - 6), m - (R - 6), (R - 6) * 2, (R - 6) * 2);
    g.restore();
  } else {
    g.fillStyle = INK;
    g.font = `800 ${R}px 'Bricolage Grotesque', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, m, m + 1);
  }
  return c;
}

/** Namensschild: Tinten-Pille mit Rand in Spielerfarbe, Name in Papierfarbe (32 px). */
export function makeNameTag(name, color, k = 1) {
  const font = "800 30px 'Bricolage Grotesque', sans-serif";
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  const tw = Math.min(320, probe.measureText(name).width);
  const w = tw + 36;
  const h = 46;
  const c = document.createElement('canvas');
  c.width = Math.ceil((w + 8) * k);
  c.height = Math.ceil((h + 8) * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  g.fillStyle = SHADOW;
  roundRect(g, 5, 6, w, h, h / 2);
  g.fill();
  g.fillStyle = INK;
  roundRect(g, 1, 1, w, h, h / 2);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 3.5;
  roundRect(g, 4, 4, w - 6, h - 6, (h - 6) / 2);
  g.stroke();
  g.fillStyle = PAPER;
  g.font = font;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(name, 1 + w / 2, 1 + h / 2 + 1, tw);
  return c;
}

/** Länge des Zielpfeils (Feldeinheiten); die gepunktete Verlängerung reicht AIM_DOTS weiter. */
export function aimLength(power) {
  return 40 + power * 280;
}
export const AIM_DOTS = 220;

/**
 * Zielhilfe: dicker weißer Pfeil mit Rand in Spielerfarbe, gepunktete Verlängerung, Stärke als
 * Farbbalken mit Zahl (gut lesbar aus 3 m).
 * @param {{x:number, y:number}|null} [plate] Mitte der Stärketafel in Feldkoordinaten
 */
export function drawAim(g, bx, by, angle, power, color, t, u = 1, plate = null) {
  const len = aimLength(power);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const x0 = bx + ca * 24 * u;
  const y0 = by + sa * 24 * u;
  const ex = bx + ca * len;
  const ey = by + sa * len;
  // Verlängerung (Vorschau der Richtung)
  g.fillStyle = 'rgba(255, 244, 220, 0.6)';
  const off = (t * 40) % 24;
  g.beginPath();
  for (let d = len + 34 * u + off; d < len + AIM_DOTS; d += 24) {
    g.moveTo(bx + ca * d + 3.5 * u, by + sa * d);
    g.arc(bx + ca * d, by + sa * d, 3.5 * u, 0, TAU);
  }
  g.fill();
  // Schaft
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(ex - ca * 16 * u, ey - sa * 16 * u);
  for (const [col, w] of [[INK, 18], [color, 14], ['#FFFFFF', 7]]) {
    g.strokeStyle = col;
    g.lineWidth = w * u;
    g.stroke();
  }
  // Spitze
  const head = (gg) => {
    gg.beginPath();
    gg.moveTo(ex + ca * 20 * u, ey + sa * 20 * u);
    gg.lineTo(ex + Math.cos(angle + 2.5) * 24 * u, ey + Math.sin(angle + 2.5) * 24 * u);
    gg.lineTo(ex + Math.cos(angle - 2.5) * 24 * u, ey + Math.sin(angle - 2.5) * 24 * u);
    gg.closePath();
  };
  head(g);
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 9 * u;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = 5 * u;
  g.stroke();
  g.fillStyle = '#FFFFFF';
  g.fill();

  // Stärke: Tafel im freien Quadranten neben dem Ball (plate, Feldkoordinaten der Mitte; siehe placePowerPlate).
  // Ohne plate wie früher neben dem Schaft auf der Seite, die nach oben zeigt.
  let mx;
  let my;
  if (plate) {
    mx = plate.x;
    my = plate.y;
  } else {
    let nx = -sa;
    let ny = ca;
    if (ny > 0) { nx = -nx; ny = -ny; }
    mx = bx + ca * Math.max(60 * u, len * 0.45) + nx * 58 * u;
    my = by + sa * Math.max(60 * u, len * 0.45) + ny * 58 * u;
  }
  drawPlate(g, mx, my, power, u);
}

/** Stärketafel: Tinten-Pille mit Prozentzahl und dreifarbigem Balken, Mitte (mx, my). */
export function drawPlate(g, mx, my, power, u = 1) {
  const w = PLATE_W * u;
  const h = PLATE_H * u;
  const px = mx - w / 2;
  const py = my - h / 2;
  g.fillStyle = SHADOW;
  roundRect(g, px + 5 * u, py + 6 * u, w, h, h / 2);
  g.fill();
  g.fillStyle = INK;
  roundRect(g, px, py, w, h, h / 2);
  g.fill();
  const pc = power > 0.85 ? '#E8473F' : power > 0.5 ? '#FFB020' : '#3FBF7F';
  g.fillStyle = pc;
  g.font = `800 ${Math.round(34 * u)}px 'Bricolage Grotesque', sans-serif`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(`${Math.round(power * 100)} %`, px + 18 * u, my + 2 * u);
  // Balken in drei Farben
  const bx0 = px + 118 * u;
  const bw = 76 * u;
  const bh = 16 * u;
  g.fillStyle = '#3A3570';
  g.fillRect(bx0, my - bh / 2, bw, bh);
  const segs = [[0, 0.5, '#3FBF7F'], [0.5, 0.85, '#FFB020'], [0.85, 1, '#E8473F']];
  for (const [a, b2, col] of segs) {
    if (power <= a) break;
    g.fillStyle = col;
    g.fillRect(bx0 + a * bw, my - bh / 2, (Math.min(power, b2) - a) * bw, bh);
  }
  g.strokeStyle = PAPER;
  g.lineWidth = 2 * u;
  g.strokeRect(bx0, my - bh / 2, bw, bh);
}

// ---------- Konfetti (Einlochen) ----------
// Papierschnipsel kommen aus dem gemeinsamen Baustein der Action-Spiele (hartes Limit, ein Pfad je Farbe).
export { makeBits as makeConfetti, drawBits as drawConfetti } from '../kit/bits.js';

// ---------- Schneefall (nur Saison, Außenwelten) ----------
const FLAKES = Array.from({ length: 60 }, (_, i) => {
  const r = seeded(i + 11);
  return { x: r(), y: r(), s: 2 + r() * 3.5, v: 0.03 + r() * 0.05, w: r() * TAU };
});
/** Schneeflocken als Papierpunkte über der ganzen Bühne (Bildschirm-Koordinaten). */
export function drawSnow(g, t, W = FIELD.w, H = FIELD.h) {
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.beginPath();
  for (const f of FLAKES) {
    const x = ((f.x + Math.sin(t * 0.6 + f.w) * 0.01) % 1) * W;
    const y = ((f.y + t * f.v) % 1) * H;
    g.moveTo(x + f.s, y);
    g.arc(x, y, f.s, 0, TAU);
  }
  g.fill();
}
