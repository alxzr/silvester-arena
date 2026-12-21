// Haubenalarm – Grafik. Statischer Hintergrund (Wohnzimmer bei Nacht, Holzstangen) wird einmal gemalt,
// Futter-Sprites einmal vorgerendert; pro Frame nur Vögel, Futter und ein paar Partikel.
import { W, H, GROUND, PERCHES } from './logic.js';
import { Bits, makeBits, makePopText, INK, PAPER } from '../kit/bits.js';
import { flat } from './flat.js';

export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---- Hintergrund --------------------------------------------------------------------------------

export function paintRoom(g, { season = false, top = 0 } = {}) {
  const r = seeded(4242);
  // Tapete (reicht bis zur Oberkante der Bühne, top px über dem Spielfeld)
  g.fillStyle = flat('#2c2348', '#1b1632');
  g.fillRect(0, -top, W, H + top);
  g.globalAlpha = 0.07;
  g.fillStyle = '#ffffff';
  for (let x = 0; x < W; x += 64) g.fillRect(x, -top, 22, H + top);
  g.globalAlpha = 0.09;
  for (let y = 30 - 64 * Math.ceil(top / 64); y < GROUND; y += 64) for (let x = (y / 64) % 2 ? 43 : 11; x < W; x += 64) {
    g.beginPath();
    g.arc(x, y, 3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  if (season) {
    // Girlande quer über die Wand
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.moveTo(0, 12);
    g.quadraticCurveTo(480, 70, 960, 12);
    g.quadraticCurveTo(1440, 70, 1920, 12);
    g.stroke();
    const cols = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'];
    for (let i = 0; i < 24; i++) {
      const t = (i + 0.5) / 24;
      const half = t < 0.5 ? t * 2 : (t - 0.5) * 2;
      const px = t * 1920;
      const py = 12 + 4 * half * (1 - half) * 29;
      g.fillStyle = cols[i % cols.length];
      g.beginPath();
      g.moveTo(px - 12, py);
      g.lineTo(px + 12, py);
      g.lineTo(px, py + 24);
      g.fill();
    }
  }

  // Fenster mit Nachthimmel
  const fx = 760;
  const fy = 72;
  const fw = 400;
  const fh = 220;
  g.fillStyle = flat('#081033', '#223a7c');
  g.fillRect(fx, fy, fw, fh);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 46; i++) {
    g.globalAlpha = 0.3 + r() * 0.7;
    g.fillRect(fx + r() * fw, fy + r() * fh * 0.7, 2, 2);
  }
  g.globalAlpha = 1;
  // Mond
  g.fillStyle = '#fff4c8';
  g.beginPath();
  g.arc(fx + fw - 70, fy + 64, 28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0d1640';
  g.beginPath();
  g.arc(fx + fw - 58, fy + 56, 24, 0, Math.PI * 2);
  g.fill();
  // Häuser
  let x = fx;
  while (x < fx + fw) {
    const w = 30 + r() * 46;
    const h = 50 + r() * 110;
    g.fillStyle = '#0a0f24';
    g.fillRect(x, fy + fh - h, w + 1, h);
    g.fillStyle = '#ffd77a';
    for (let wy = fy + fh - h + 10; wy < fy + fh - 10; wy += 16) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() < 0.28) g.fillRect(wx, wy, 5, 7);
    x += w;
  }
  // Fensterrahmen + Kreuz
  g.strokeStyle = '#7a4c2a';
  g.lineWidth = 18;
  g.strokeRect(fx, fy, fw, fh);
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(fx + fw / 2, fy);
  g.lineTo(fx + fw / 2, fy + fh);
  g.moveTo(fx, fy + fh * 0.45);
  g.lineTo(fx + fw, fy + fh * 0.45);
  g.stroke();
  g.fillStyle = '#8a5a34';
  g.fillRect(fx - 26, fy + fh + 6, fw + 52, 16);
  // Vorhänge
  for (const side of [-1, 1]) {
    const cx = side < 0 ? fx - 40 : fx + fw + 40;
    g.fillStyle = flat('#6d1f3a', '#a3345a', '#5c1830');
    g.beginPath();
    g.moveTo(cx - 70, fy - 50);
    g.lineTo(cx + 70, fy - 50);
    g.quadraticCurveTo(cx + side * 30, fy + fh * 0.6, cx + 60, fy + fh + 60);
    g.lineTo(cx - 60, fy + fh + 60);
    g.quadraticCurveTo(cx - side * 30, fy + fh * 0.6, cx - 70, fy - 50);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 3;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.moveTo(cx + i * 22, fy - 40);
      g.quadraticCurveTo(cx + i * 14 + side * 20, fy + fh * 0.6, cx + i * 20, fy + fh + 50);
      g.stroke();
    }
  }
  g.fillStyle = '#c9a25a';
  g.fillRect(fx - 130, fy - 58, fw + 260, 10);

  // Bilderrahmen links, Wanduhr rechts
  frame(g, 150, 100, 190, 150, (gg) => {
    gg.fillStyle = '#e9d9a6';
    gg.fillRect(0, 0, 190, 150);
    drawBird(gg, { x: 95, y: 140, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: 1, eat: 0, walk: 0, flap: 0 }, '#e04f6b', 0, { scale: 1.05 });
  });
  clock(g, 1660, 180);

  // Warmes Lampenlicht
  g.fillStyle = flat('rgba(255, 200, 120, 0.22)', 'rgba(255, 200, 120, 0)');
  g.fillRect(0, 0, W, H);
  // Käfigboden (Sand mit Hülsen)
  const floorY = GROUND + 18;
  g.fillStyle = flat('#d9b77a', '#a8834a');
  g.fillRect(0, floorY, W, H - floorY);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(120,85,40,0.35)' : 'rgba(255,240,200,0.35)';
    g.fillRect(r() * W, floorY + 6 + r() * (H - floorY), 2, 2);
  }
  for (let i = 0; i < 60; i++) {
    g.save();
    g.translate(r() * W, floorY + 16 + r() * (H - floorY - 20));
    g.rotate(r() * 6);
    g.fillStyle = 'rgba(60,45,30,0.55)';
    g.beginPath();
    g.ellipse(0, 0, 5, 2.4, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // Zimmerpalme und Schaukel hinter den Sitzstangen
  g.save();
  g.translate(1650, GROUND);
  for (let i=-3;i<=3;i++) {
    g.save();
    g.rotate(i*.35);
    g.fillStyle = i%2 ? '#326252' : '#427464';
    g.beginPath();
    g.ellipse(0,-95,17,92,0,0,Math.PI*2);
    g.fill();
    g.restore();
  }
  g.fillStyle='#aa654d';
  g.fillRect(-42,-64,84,64);
  g.fillStyle='#df9569';
  g.fillRect(-48,-68,96,12);
  g.restore();
  rope(g, 440, 0, 204);
  rope(g, 590, 0, 204);
  g.fillStyle='#85604b';
  g.fillRect(426,204,178,15);
  // Napf & Leiter
  bowl(g, 1780, floorY + 16);
  ladder(g, 120, GROUND, PERCHES[0].y);

  // Stangen
  for (const p of PERCHES) {
    rope(g, p.x1 + 30, 0, p.y);
    rope(g, p.x2 - 30, 0, p.y);
    perch(g, p.x1, p.x2, p.y, r);
  }
  perch(g, -20, W + 20, GROUND, r, 30);
  // Glöckchen unter der mittleren Stange
  bell(g, (PERCHES[2].x1 + PERCHES[2].x2) / 2, PERCHES[2].y + 18);
}

export function frame(g, x, y, w, h, paint) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(8, 10, w, h);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  paint(g);
  g.restore();
  g.strokeStyle = '#b8873e';
  g.lineWidth = 12;
  g.strokeRect(0, 0, w, h);
  g.strokeStyle = '#e8c27a';
  g.lineWidth = 2;
  g.strokeRect(-5, -5, w + 10, h + 10);
  g.restore();
}

export function clock(g, x, y) {
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath();
  g.arc(x + 6, y + 8, 70, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#7a4c2a';
  g.beginPath();
  g.arc(x, y, 70, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f7efd9';
  g.beginPath();
  g.arc(x, y, 58, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#3b2a1a';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.lineWidth = i % 3 ? 2 : 4;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * 46, y + Math.sin(a) * 46);
    g.lineTo(x + Math.cos(a) * 54, y + Math.sin(a) * 54);
    g.stroke();
  }
  // 5 vor 12
  g.lineCap = 'round';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x, y - 30);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + Math.cos(-Math.PI / 2 - Math.PI / 6) * 46, y + Math.sin(-Math.PI / 2 - Math.PI / 6) * 46);
  g.stroke();
  g.lineCap = 'butt';
}

export function rope(g, x, y1, y2) {
  g.strokeStyle = '#b59a6a';
  g.lineWidth = 5;
  g.setLineDash([7, 5]);
  g.beginPath();
  g.moveTo(x, y1);
  g.lineTo(x, y2);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x + 2, y1);
  g.lineTo(x + 2, y2);
  g.stroke();
}

export function perch(g, x1, x2, y, r, th = 22) {
  // Schatten
  g.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(g, x1 + 6, y + 10, x2 - x1, th, th / 2);
  g.fill();
  g.fillStyle = flat('#c18a52', '#8f5a30', '#5e381b');
  roundRect(g, x1, y - 2, x2 - x1, th, th / 2);
  g.fill();
  // Rinde
  g.strokeStyle = 'rgba(60,32,14,0.5)';
  g.lineWidth = 2;
  for (let x = x1 + 20; x < x2 - 20; x += 26 + r() * 40) {
    g.beginPath();
    g.moveTo(x, y + 3 + r() * 4);
    g.quadraticCurveTo(x + 14, y + th * 0.5, x + 30 + r() * 20, y + th - 6);
    g.stroke();
  }
  for (let i = 0; i < (x2 - x1) / 160; i++) {
    const kx = x1 + 40 + r() * (x2 - x1 - 80);
    g.fillStyle = '#5a3418';
    g.beginPath();
    g.ellipse(kx, y + th * 0.45, 7, 4, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Landekante: dunkle Unterseite, helle Oberkante (Licht von links oben) – spielbare Stangen heben sich
  // so klar von Hintergrundästen ab
  g.fillStyle = 'rgba(40,20,8,0.45)';
  roundRect(g, x1 + 6, y + th - 8, x2 - x1 - 12, 6, 3);
  g.fill();
  g.fillStyle = '#f3d3a0';
  roundRect(g, x1 + 6, y - 2, x2 - x1 - 12, 4, 2);
  g.fill();
}

function bell(g, x, y) {
  g.strokeStyle = '#b59a6a';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x, y - 14);
  g.lineTo(x, y + 6);
  g.stroke();
  g.fillStyle = flat('#b7861b', '#ffe08a', '#a3730f');
  g.beginPath();
  g.moveTo(x - 6, y + 6);
  g.quadraticCurveTo(x - 18, y + 14, x - 20, y + 36);
  g.lineTo(x + 20, y + 36);
  g.quadraticCurveTo(x + 18, y + 14, x + 6, y + 6);
  g.fill();
  g.fillStyle = '#7a5208';
  g.beginPath();
  g.arc(x, y + 39, 5, 0, Math.PI * 2);
  g.fill();
}

export function bowl(g, x, y) {
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath();
  g.ellipse(x + 4, y + 30, 70, 14, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = flat('#5fb6e8', '#2a6f9e');
  g.beginPath();
  g.moveTo(x - 68, y - 6);
  g.lineTo(x + 68, y - 6);
  g.lineTo(x + 52, y + 28);
  g.lineTo(x - 52, y + 28);
  g.fill();
  g.fillStyle = '#9fdcff';
  g.beginPath();
  g.ellipse(x, y - 6, 68, 12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#5a3c1c';
  g.beginPath();
  g.ellipse(x, y - 4, 56, 8, 0, 0, Math.PI * 2);
  g.fill();
  const rr = seeded(77);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = rr() < 0.5 ? '#e8d6a0' : '#2b2118';
    g.beginPath();
    g.ellipse(x - 50 + rr() * 100, y - 6 + rr() * 6, 4, 2, rr() * 3, 0, Math.PI * 2);
    g.fill();
  }
}

function ladder(g, x, yBottom, yTop) {
  g.strokeStyle = '#a7743f';
  g.lineWidth = 8;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x - 26, yBottom);
  g.lineTo(x - 6, yTop);
  g.moveTo(x + 26, yBottom);
  g.lineTo(x + 46, yTop);
  g.stroke();
  g.lineWidth = 6;
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    const y = yBottom + (yTop - yBottom) * t;
    g.beginPath();
    g.moveTo(x - 26 + 20 * t, y);
    g.lineTo(x + 26 + 20 * t, y);
    g.stroke();
  }
  g.lineCap = 'butt';
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---- Nymphensittich -----------------------------------------------------------------------------
//
// Die aufwendigen, starren Teile (Körper und Kopf mit Verläufen, Flügel, Schwanz, Haube in wenigen
// Stellungen, Partyhut) werden je Gefiedervariante einmal als Sprite vorgerendert und pro Bild nur
// noch mit der passenden Transformation gestempelt. Was sich ständig bewegt (Augen, Schnabel,
// Halstuch, Füße) bleibt ein kleiner Pfad. Der Sprite-Speicher ist begrenzt (LRU).

const GREY = '#9aa1ab';
const GREY_D = '#6b717b';
const YELLOW = '#f6d64a';
const CHEEK = '#f2892a';
const PLUMAGE = [
  ['#b4bac2', GREY_D, '#5f6670'], ['#fff8df', '#dfba5a', '#ffe983'],
  ['#adb6c9', '#3b4158', '#525a6c'], ['#ffecac', '#817663', '#817976'],
];
const CREST_STEPS = 24; // Haubenstellungen (flach … steil)
const BIRD_BUDGET = 8 * 2 ** 20; // Bytes für Vogel-Sprites

const birdParts = new Map(); // Schlüssel → { c, x, y, w, h, bytes } in Einfügereihenfolge = LRU
let birdBytes = 0;

function makeCanvas(w, h) {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/** Vorgerendertes Teil: paint zeichnet in lokalen Koordinaten innerhalb box [x0,y0,x1,y1]; res = Pixel je Einheit. */
function part(key, box, res, paint) {
  const id = `${key}@${res}`;
  let e = birdParts.get(id);
  if (e) {
    birdParts.delete(id); // zuletzt benutzt → ans Ende
    birdParts.set(id, e);
    return e;
  }
  const [x0, y0, x1, y1] = box;
  const w = Math.ceil((x1 - x0) * res);
  const h = Math.ceil((y1 - y0) * res);
  const c = makeCanvas(w, h);
  const pg = c.getContext('2d');
  pg.scale(res, res);
  pg.translate(-x0, -y0);
  pg.lineCap = 'round';
  paint(pg);
  e = { c, x: x0, y: y0, w: w / res, h: h / res, bytes: w * h * 4 };
  birdParts.set(id, e);
  birdBytes += e.bytes;
  for (const [k, old] of birdParts) {
    if (birdBytes <= BIRD_BUDGET) break;
    if (k === id) continue;
    birdParts.delete(k);
    birdBytes -= old.bytes;
  }
  return e;
}

function stamp(g, e) {
  g.drawImage(e.c, e.x, e.y, e.w, e.h);
}

/** Für Tests/Messung: Anzahl und Speicher der Vogel-Sprites. */
export function birdSpriteStats() {
  return { count: birdParts.size, bytes: birdBytes, budget: BIRD_BUDGET };
}

/** Schwanz: air = in der Luft, fan = im Sinkflug aufgefächert (drei Federlagen um den Ansatz gedreht). */
function tailPart(variant, air, res, fan = false) {
  const [, dark, wing] = PLUMAGE[variant % 4];
  if (fan) {
    return part(`tail${variant % 4}f`, [-92, -62, -2, 34], res, (g) => {
      for (const [a, c] of [[-0.34, dark], [0.24, dark], [-0.05, wing]]) {
        g.save();
        g.translate(-14, -34);
        g.rotate(a);
        g.translate(14, 34);
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(-18, -38);
        g.quadraticCurveTo(-50, -18, -78, -8);
        g.lineTo(-66, 0);
        g.quadraticCurveTo(-34, -12, -8, -28);
        g.fill();
        g.restore();
      }
    });
  }
  return part(`tail${variant % 4}${air ? 'a' : 'g'}`, [-82, -46, -4, 18], res, (g) => {
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(-20, -40);
    g.quadraticCurveTo(-52, -18, air ? -78 : -70, air ? -8 : 10);
    g.lineTo(air ? -66 : -60, air ? -2 : 14);
    g.quadraticCurveTo(-34, -14, -8, -28);
    g.fill();
    g.fillStyle = wing;
    g.beginPath();
    g.moveTo(-16, -36);
    g.quadraticCurveTo(-44, -16, -62, 8);
    g.lineTo(-56, 10);
    g.quadraticCurveTo(-32, -12, -8, -30);
    g.fill();
  });
}

function bodyPart(variant, res) {
  const [light, dark] = PLUMAGE[variant % 4];
  return part(`body${variant % 4}`, [-36, -91, 28, -5], res, (g) => {
    g.fillStyle = flat(light, dark);
    g.beginPath();
    g.ellipse(-4, -48, 27, 40, 0.28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.ellipse(6, -42, 14, 26, 0.28, 0, Math.PI * 2);
    g.fill();
  });
}

function wingPart(variant, res) {
  const wing = PLUMAGE[variant % 4][2];
  return part(`wing${variant}`, [-30, -11, 14, 59], res, (g) => {
    g.fillStyle = wing;
    g.beginPath();
    g.ellipse(-8, 24, 15, 33, 0.38, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f4f4f2';
    g.beginPath();
    g.ellipse(-3, 22, 6, 17, 0.38, 0, Math.PI * 2);
    if (variant === 3) g.ellipse(-14, 15, 7, 13, 0.4, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(-16 + i * 4, 34 + i * 4);
      g.lineTo(-24 + i * 4, 52 + i * 2);
      g.stroke();
    }
  });
}

/** Haube (3 Federn), crest 0 = flach nach hinten … 1 = steil nach oben. */
function crestPart(white, crest, res) {
  const step = Math.round(crest * CREST_STEPS);
  return part(`crest${white ? 'w' : 'y'}${step}`, [-42, -154, 26, -94], res, (g) => {
    const base = -2.75 + (step / CREST_STEPS) * 1.05;
    for (let i = 2; i >= 0; i--) {
      const a = base + i * 0.2;
      const len = 36 - i * 5;
      const sx = 4 - i * 3;
      const sy = -110 + i * 2;
      const ex = sx + Math.cos(a) * len;
      const ey = sy + Math.sin(a) * len;
      const cx = sx + Math.cos(a + 0.5) * len * 0.55;
      const cy = sy + Math.sin(a + 0.5) * len * 0.55;
      g.strokeStyle = white ? '#eee' : i ? '#d9be3e' : YELLOW;
      g.lineWidth = 7 - i;
      g.beginPath();
      g.moveTo(sx, sy);
      g.quadraticCurveTo(cx, cy, ex, ey);
      g.stroke();
      g.strokeStyle = GREY;
      g.lineWidth = 4 - i;
      g.beginPath();
      g.moveTo(sx + (ex - sx) * 0.75, sy + (ey - sy) * 0.75);
      g.lineTo(ex, ey);
      g.stroke();
    }
  });
}

function headPart(variant, res) {
  const wing = PLUMAGE[variant % 4][2];
  const white = variant === 2;
  return part(`head${variant}`, [-19, -117, 31, -67], res, (g) => {
    g.fillStyle = flat(white ? '#fff' : '#fff2a0', white ? '#eef2fa' : YELLOW, white ? '#a4afbd' : '#d6b23a');
    g.beginPath();
    g.arc(6, -92, 23, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = wing;
    g.beginPath();
    g.arc(6, -92, 23, Math.PI * 0.62, Math.PI * 1.25);
    g.quadraticCurveTo(-4, -92, -6, -73);
    g.fill();
    // Wangenfleck
    if (white) g.fillStyle = '#dfe5f1';
    else {
      g.fillStyle = flat(CHEEK, CHEEK, 'rgba(242,137,42,0)');
    }
    g.beginPath();
    g.arc(15, -84, 10, 0, Math.PI * 2);
    g.fill();
  });
}

/** Partyhut in Spielerfarbe (Kopf-Koordinaten, schräg aufgesetzt). */
function hatPart(color, res) {
  return part(`hat${color}`, [-31, -151, 7, -103], res, (g) => {
    g.translate(-8, -112);
    g.rotate(-0.45);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-13, 0);
    g.lineTo(13, 0);
    g.lineTo(0, -34);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.moveTo(-7, -14);
    g.lineTo(7, -14);
    g.lineTo(4.5, -21);
    g.lineTo(-4.5, -21);
    g.fill();
    g.fillStyle = '#ffd34d';
    g.beginPath();
    g.arc(0, -35, 5, 0, Math.PI * 2);
    g.fill();
  });
}

/**
 * Nymphensittich, Füße bei (b.x, b.y). Haube: flach (betäubt) … steil (aufgeregt/glücklich).
 * @param {object} b Vogelzustand (x, y, facing, vx, vy, ground, stun, happy, eat, walk, flap)
 * @param {string} color Spielerfarbe (Halstuch)
 */
export function drawBird(g, b, color, t, { scale = 1, hat = false, variant = 0, glow = false, shadow = true, land = null } = {}) {
  const white = variant === 2;
  const stunned = b.stun > 0;
  const air = !b.ground;
  const rising = air && b.vy < -40; // Absprung: Beine anziehen, Flügel am Ansatz öffnen
  const sinking = air && b.vy > 60; // Sinkflug: Schwanz auffächern
  // Landung (land = Sekunden seit dem Aufsetzen, null = keine): Körper federt ~90 ms um höchstens 5 % ein,
  // danach schwingt die Haube einmal nach (sie hinkt dem Körper hinterher). Füße bleiben dabei auf der
  // Stange (Stauchung um den Fußpunkt).
  const squash = land != null && land < 0.09 ? 0.05 * Math.sin((Math.PI * land) / 0.09) : 0;
  const cl = land == null ? -1 : land - 0.06;
  const crestKick = cl >= 0 && cl < 0.34 ? 0.22 * Math.sin((2 * Math.PI * cl) / 0.34) * (1 - cl / 0.34) : 0;
  const mood = b.mood?.kind;
  const mk = b.mood ? Math.sin(Math.PI * Math.min(1, 1 - b.mood.t / b.mood.dur)) : 0; // 0 → 1 → 0
  let bob = !air && Math.abs(b.vx) > 20 ? Math.abs(Math.sin(b.walk * 3.2)) * 5 : Math.sin(t * 2.4 + b.x * 0.01) * 1.2;
  if (mood === 'dance' && !air) bob += Math.abs(Math.sin(t * 14)) * 14 * mk;
  const crest = stunned ? 0 : mood === 'huff' || mood === 'dance' ? 1 : Math.max(0, Math.min(1, 0.35 + b.happy * 0.9 + (air ? 0.35 : 0) - crestKick));
  // Sprite-Auflösung: Pixel je Vogel-Einheit (großer Sänger im Finale schärfer)
  const res = scale > 1.6 ? 3 : 2;
  g.save();
  g.translate(b.x, b.y);
  g.scale(b.facing * scale, scale);
  if (glow) {
    g.fillStyle = typeof glow === 'string' ? glow : 'rgba(255, 220, 120, 0.18)';
    g.beginPath();
    g.arc(0, -60, 92, 0, Math.PI * 2);
    g.fill();
  }
  // Schatten nur am Boden (im Spiel zeichnet tv.js ihn selbst auf die Fläche darunter: shadow = false)
  if (!air && shadow) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(-6, 4, 34, 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (squash) g.scale(1 + squash * 0.6, 1 - squash);
  g.translate(0, -bob);
  const lean = air ? -0.12 : Math.max(-0.2, Math.min(0.2, (b.vx * b.facing) / 3000));
  g.rotate(lean + (mood === 'dance' ? Math.sin(t * 16) * 0.18 * mk : mood === 'shake' ? Math.sin(t * 46) * 0.16 * mk : 0));
  if (mood === 'huff') {
    // empört aufplustern: Körper wird rund, kleine Wut-Striche
    const p = 1 + 0.16 * mk;
    g.translate(0, -50);
    g.scale(p, 1 + 0.08 * mk);
    g.translate(0, 50);
  }

  // Füße
  g.strokeStyle = '#b98f86';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  if (rising) {
    // angezogen, Zehen nach hinten
    g.moveTo(-6, -14); g.lineTo(-15, -9);
    g.moveTo(6, -14); g.lineTo(-3, -9);
  } else if (air) {
    g.moveTo(-6, -14); g.lineTo(-10, -2);
    g.moveTo(6, -14); g.lineTo(4, -2);
  } else {
    g.moveTo(-8, -14); g.lineTo(-8, 0); g.lineTo(-16, 1);
    g.moveTo(6, -14); g.lineTo(6, 0); g.lineTo(-2, 1);
  }
  g.stroke();

  // Schwanz (wippt um seinen Ansatz)
  const base = g.getTransform();
  g.translate(-16, -35);
  g.rotate(Math.sin(t * 5 - 0.7) * 0.07 + (air ? Math.sin(t * 12) * (sinking ? 0.05 : 0.15) : 0));
  g.translate(16, 35);
  stamp(g, tailPart(variant, air, res, sinking));
  g.setTransform(base);
  // Körper
  stamp(g, bodyPart(variant, res));

  // Flügel (flattert in der Luft)
  const flapA = air ? (b.flap > 0 || b.vy > 0 ? Math.sin(t * 38) * 0.8 - 0.6 : rising ? -0.85 : -0.25) : stunned ? 0.25 : 0;
  g.translate(-6, -72);
  g.rotate(flapA);
  stamp(g, wingPart(variant, res));
  g.setTransform(base);

  // Halstuch in Spielerfarbe
  g.strokeStyle = color;
  g.lineWidth = 8;
  g.beginPath();
  g.arc(4, -86, 19, 0.35 * Math.PI, 0.95 * Math.PI);
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-10, -72);
  g.lineTo(-26, -62 + Math.sin(t * 9) * 3);
  g.lineTo(-20, -56 + Math.sin(t * 9 + 1) * 3);
  g.closePath();
  g.fill();

  g.translate(4,-85);
  g.rotate(b.whistle ? .13*Math.sin(t*17) : b.eat > 0 ? .25 : !air && !stunned ? Math.max(0, Math.sin(t*1.6+variant)-.72) : 0);
  g.translate(-4,85);
  // Haube (3 Federn) und Kopf mit Wangenfleck
  stamp(g, crestPart(white, crest, res));
  stamp(g, headPart(variant, res));
  // Auge
  if (stunned) {
    g.strokeStyle = '#1b1b1f';
    g.lineWidth = 2.4;
    g.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = k * 0.9 + t * 8;
      const rr = 1 + k * 0.35;
      const px = 15 + Math.cos(a) * rr;
      const py = -97 + Math.sin(a) * rr;
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.stroke();
  } else if ((t+variant*.87)%3.8 < .13) {
    g.strokeStyle='#16161a';
    g.lineWidth=2;
    g.beginPath(); g.moveTo(11,-97); g.lineTo(19,-97); g.stroke();
  } else {
    g.fillStyle = '#16161a';
    g.beginPath();
    g.arc(15, -97, b.happy > 0.6 ? 3.2 : 4.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(16.4, -98.6, 1.4, 0, Math.PI * 2);
    g.fill();
  }
  // Schnabel
  // b.beak: feste Schnabelöffnung (Pfeif-Finale, im Takt des gerade gespielten Tons)
  const open = b.beak != null ? b.beak : b.eat > 0 ? 4 + Math.sin(t*48)*3 : b.whistle ? 4 + Math.sin(t * 30) * 2 : 0;
  g.fillStyle = '#c9b2a6';
  g.beginPath();
  g.moveTo(25, -98);
  g.quadraticCurveTo(37, -95, 34, -86);
  g.quadraticCurveTo(30, -90, 26, -88);
  g.closePath();
  g.fill();
  g.fillStyle = '#a98f83';
  g.beginPath();
  g.moveTo(26, -88 + open * 0.2);
  g.quadraticCurveTo(31, -84 + open, 25, -82 + open);
  g.closePath();
  g.fill();

  if (hat) stamp(g, hatPart(color, res));
  if (b.munch > 0) {
    // Riesenkolben im Schnabel
    const sp = itemSprites().cob;
    g.save();
    g.translate(40, -84);
    g.rotate(1.25 + Math.sin(t * 20) * 0.08);
    g.drawImage(sp, -sp.width * 0.22, -sp.height * 0.22, sp.width * 0.44, sp.height * 0.44);
    g.restore();
  }
  if (mood === 'huff') {
    g.strokeStyle = `rgba(255,120,110,${mk})`;
    g.lineWidth = 4;
    g.lineCap = 'round';
    for (const [x, y, a] of [[-44, -70, 2.6], [-46, -40, 3.1], [36, -40, 0.1]]) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
      g.stroke();
    }
    g.lineCap = 'butt';
  }
  g.restore();

  if (b.wet > 0) {
    // Tropfen perlen ab
    g.fillStyle = '#8fd3ff';
    for (let i = 0; i < 3; i++) {
      const ph = (t * 1.6 + i / 3) % 1;
      g.globalAlpha = Math.min(1, b.wet) * (1 - ph);
      g.beginPath();
      g.ellipse(b.x + (i - 1) * 26 * scale, b.y - (110 - ph * 90) * scale, 3.5 * scale, 5 * scale, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  // Sternchen um den Kopf (betäubt) – ohne Spiegelung zeichnen
  if (stunned) {
    for (let i = 0; i < 3; i++) {
      const a = t * 5 + (i * Math.PI * 2) / 3;
      star(g, b.x + Math.cos(a) * 34 * scale, b.y - (124 + Math.sin(a) * 9) * scale, 7 * scale, '#ffe066');
    }
  }
}

export function star(g, x, y, r, color) {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

/**
 * Schatten eines Vogels auf der Fläche, auf der er steht bzw. über der er fliegt (x1…x2 = Ausdehnung der
 * Stange, null = Boden). h = Höhe der Füße über der Fläche: schmaler, je höher; ragt nie über das
 * Stangenende hinaus. Hängt nur eine Ellipse an den aktuellen Pfad – der Aufrufer füllt alle Schatten
 * gleicher Deckkraft auf einmal (ein fill statt einem je Vogel). Gibt false zurück, wenn zu hoch.
 */
export function shadowPath(g, x, y, scale, facing, h = 0, x1 = null, x2 = null) {
  const k = 1 - Math.min(1, Math.max(0, h) / 380);
  if (k <= 0.05) return false;
  let rx = 34 * scale * (0.55 + 0.45 * k);
  let cx = x - 6 * facing * scale;
  if (x1 != null) {
    rx = Math.min(rx, (x2 - x1) / 2);
    cx = Math.max(x1 + rx, Math.min(x2 - rx, cx));
  }
  const cy = y + 4 * scale;
  g.moveTo(cx + rx, cy);
  g.ellipse(cx, cy, rx, 6 * scale * (0.6 + 0.4 * k), 0, 0, Math.PI * 2);
  return true;
}

// ---- Futter -------------------------------------------------------------------------------------

function sprite(w, h, paint) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  g.translate(w / 2, h / 2);
  paint(g);
  return c;
}

let SPRITES = null;
export function itemSprites() {
  if (SPRITES) return SPRITES;
  const seed = sprite(40, 56, (g) => {
    g.fillStyle = '#1f1d22';
    g.beginPath();
    g.moveTo(0, -24);
    g.quadraticCurveTo(15, -6, 9, 18);
    g.quadraticCurveTo(0, 26, -9, 18);
    g.quadraticCurveTo(-15, -6, 0, -24);
    g.fill();
    g.strokeStyle = '#eceae4';
    g.lineWidth = 2.4;
    for (const x of [-5, 0, 5]) {
      g.beginPath();
      g.moveTo(x * 0.4, -20);
      g.quadraticCurveTo(x * 1.3, 0, x, 20);
      g.stroke();
    }
  });
  const spray = (base, dark, shine) => sprite(64, 110, (g) => {
    g.strokeStyle = '#9b7a3a';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, 50);
    g.lineTo(0, -46);
    g.stroke();
    const rr = seeded(base.length * 31);
    for (let i = 0; i < 90; i++) {
      const t = rr();
      const y = -42 + t * 82;
      const wdt = Math.sin(t * Math.PI) * 18 + 4;
      const x = (rr() - 0.5) * 2 * wdt;
      g.fillStyle = rr() < 0.3 ? dark : base;
      g.beginPath();
      g.arc(x, y, 4.2, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = shine;
    for (let i = 0; i < 18; i++) {
      g.beginPath();
      g.arc(-6 + rr() * 8, -30 + rr() * 60, 1.8, 0, Math.PI * 2);
      g.fill();
    }
  });
  const bomb = sprite(60, 96, (g) => {
    g.fillStyle = flat('#8e1020', '#ff4a4a', '#7a0b18');
    roundRect(g, -16, -26, 32, 62, 6);
    g.fill();
    g.fillStyle = '#ffd34d';
    g.fillRect(-16, -18, 32, 6);
    g.fillRect(-16, 24, 32, 6);
    star(g, 0, 4, 9, '#ffd34d');
    g.strokeStyle = '#3a2a1a';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -26);
    g.quadraticCurveTo(10, -38, 4, -44);
    g.stroke();
  });
  // Riesenkolben: dicker, rötlicher Kolben mit Bändchen
  const cob = sprite(96, 150, (g) => {
    g.strokeStyle = '#9b7a3a';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(0, 70);
    g.lineTo(0, -66);
    g.stroke();
    const rr = seeded(4711);
    for (let i = 0; i < 170; i++) {
      const t = rr();
      const y = -60 + t * 116;
      const wdt = Math.sin(t * Math.PI) * 28 + 6;
      g.fillStyle = rr() < 0.3 ? '#b8643a' : rr() < 0.5 ? '#e89a5a' : '#f2c27a';
      g.beginPath();
      g.arc((rr() - 0.5) * 2 * wdt, y, 5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#ff5f8a';
    g.fillRect(-14, 52, 28, 9);
    g.beginPath();
    g.moveTo(0, 56);
    g.lineTo(-18, 72);
    g.lineTo(-8, 74);
    g.closePath();
    g.moveTo(0, 56);
    g.lineTo(18, 72);
    g.lineTo(8, 74);
    g.closePath();
    g.fill();
  });
  // Glöckchen: golden, mit rotem Band
  const bellSp = sprite(70, 80, (g) => {
    g.fillStyle = flat('#b7861b', '#ffe9a0', '#a3730f');
    g.beginPath();
    g.moveTo(-8, -22);
    g.quadraticCurveTo(-24, -14, -26, 18);
    g.lineTo(26, 18);
    g.quadraticCurveTo(24, -14, 8, -22);
    g.closePath();
    g.fill();
    g.fillStyle = '#7a5208';
    g.beginPath();
    g.arc(0, 22, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e0303a';
    g.beginPath();
    g.ellipse(-10, -26, 12, 7, -0.4, 0, Math.PI * 2);
    g.ellipse(10, -26, 12, 7, 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillRect(-14, -8, 4, 18);
  });
  // Feder: hellblau-weiß
  const featherSp = sprite(50, 110, (g) => {
    g.rotate(0.35);
    g.fillStyle = flat('#ffffff', '#5fc8ff');
    g.beginPath();
    g.moveTo(0, -48);
    g.quadraticCurveTo(22, -10, 4, 38);
    g.lineTo(-4, 38);
    g.quadraticCurveTo(-22, -10, 0, -48);
    g.fill();
    g.strokeStyle = '#2a6f9e';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(0, -44);
    g.lineTo(0, 50);
    g.stroke();
    g.strokeStyle = 'rgba(42,111,158,0.5)';
    g.lineWidth = 1.5;
    for (let y = -30; y < 30; y += 9) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(12, y - 8);
      g.moveTo(0, y);
      g.lineTo(-12, y - 8);
      g.stroke();
    }
  });
  SPRITES = {
    seed,
    millet: spray('#e8cf8a', '#c9a75a', 'rgba(255,255,255,0.5)'),
    gold: spray('#ffd34d', '#e0a800', 'rgba(255,255,255,0.9)'),
    bomb,
    cob,
    bell: bellSp,
    feather: featherSp,
  };
  return SPRITES;
}

export const POWER_COLORS = { cob: '#ff9a5a', bell: '#ffd34d', feather: '#7fd8ff' };
const POWER_FILL = { cob: 'rgba(255,154,90,0.16)', bell: 'rgba(255,211,77,0.16)', feather: 'rgba(127,216,255,0.16)' };

/**
 * Sprechblase über dem Vogel („Tschilp!“, „Hey!“). above = Oberkante des Namensschilds: die Blase samt
 * Spitze bleibt darüber. minY = oberste erlaubte Kante (Canvas reicht über das Spielfeld hinaus).
 */
export function drawSay(g, b, scale = 1, { above = Infinity, minY = 8 } = {}) {
  if (!b.say) return;
  const a = Math.min(1, b.say.t * 3, (1.5 - b.say.t) * 8);
  const text = b.say.text;
  g.font = '800 30px "Segoe UI", Roboto, sans-serif';
  const w = g.measureText(text).width + 30;
  const h = 46;
  const side = b.facing >= 0 ? 1 : -1;
  let x = b.x + side * 44 * scale + (side > 0 ? 0 : -w);
  x = Math.max(8, Math.min(1920 - w - 8, x));
  const y = Math.max(minY, Math.min(b.y - 214 * scale, above - h - 20));
  g.globalAlpha = a;
  g.fillStyle = '#fffdf5';
  roundRect(g, x, y, w, h, 18);
  g.fill();
  const tipX = Math.max(x + 18, Math.min(x + w - 18, b.x + side * 30 * scale));
  g.beginPath();
  g.moveTo(tipX - 9, y + h - 2);
  g.lineTo(tipX + 9, y + h - 2);
  g.lineTo(tipX - side * 6, y + h + 16);
  g.closePath();
  g.fill();
  g.fillStyle = '#1b1830';
  g.textAlign = 'center';
  g.fillText(text, x + w / 2, y + 33);
  g.globalAlpha = 1;
}

export function drawItem(g, it, t) {
  const sp = itemSprites()[it.kind];
  const fading = it.kind !== 'bomb' && it.landed && it.life < 1.2;
  if (fading && Math.floor(t * 10) % 2) return;
  g.save();
  g.translate(it.x, it.y);
  const upright = it.kind === 'bomb' || it.kind === 'bell' || it.kind === 'feather';
  if (it.landed) {
    g.translate(0, it.kind === 'seed' ? -6 : it.kind === 'bomb' ? -20 : upright ? -32 : it.kind === 'cob' ? -18 : -14);
    g.rotate(upright ? 0 : Math.PI / 2 * (it.id % 2 ? 1 : -1));
  } else g.rotate(upright ? Math.sin(it.rot) * 0.3 : it.rot);
  if (it.kind === 'gold') {
    g.fillStyle = 'rgba(255, 220, 90, 0.28)';
    g.beginPath();
    g.arc(0, 0, 46 + Math.sin(t * 6) * 6, 0, Math.PI * 2);
    g.fill();
  }
  const power = it.kind === 'cob' || it.kind === 'bell' || it.kind === 'feather';
  if (power) {
    // Power-up: pulsierender Ring in der Wirkfarbe – unverwechselbar mit normalem Futter
    const c = POWER_COLORS[it.kind];
    g.strokeStyle = c;
    g.lineWidth = 5;
    g.globalAlpha = 0.55 + 0.35 * Math.sin(t * 7);
    g.beginPath();
    g.arc(0, 0, 44 + Math.sin(t * 7) * 4, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = POWER_FILL[it.kind];
    g.beginPath();
    g.arc(0, 0, 40, 0, Math.PI * 2);
    g.fill();
  }
  const s = it.kind === 'millet' || it.kind === 'gold' ? 0.62 : it.kind === 'cob' ? 0.6 : it.kind === 'bell' || it.kind === 'feather' ? 0.82 : 0.72;
  g.drawImage(sp, (-sp.width / 2) * s, (-sp.height / 2) * s, sp.width * s, sp.height * s);
  if (it.kind === 'gold') star(g, Math.cos(t * 3) * 14, -22 + Math.sin(t * 4) * 8, 6, '#fff');
  g.restore();
  if (it.kind === 'bomb') {
    // Funkelnde Lunte; kurz vor dem Knall blinkt der Böller
    const top = it.landed ? [it.x + 3, it.y - 20 - 33 * 0.72] : [it.x, it.y - 30];
    for (let i = 0; i < 5; i++) {
      const a = t * 20 + i * 1.3;
      g.fillStyle = i % 2 ? '#ffd34d' : '#ff8a3d';
      g.fillRect(top[0] + Math.cos(a) * 6, top[1] + Math.sin(a) * 6, 3, 3);
    }
    if (it.landed && it.fuse < 0.5 && Math.floor(t * 16) % 2) {
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.beginPath();
      g.arc(it.x, it.y - 22, 30, 0, Math.PI * 2);
      g.fill();
    }
  }
}

// ---- Effekte ------------------------------------------------------------------------------------

/**
 * Kleine Partikel: Federn, Papierschnipsel (gemeinsames Muster aus web/games/kit/bits.js, hartes Limit),
 * Punkte-Popups (Display-Schrift mit Tintenkontur), Druckwellen.
 */
export class Fx {
  constructor() {
    this.list = [];
    this.bits = new Bits();
    this.texts = new Map();
    this.t = 0;
    this.eco = false;
    // eigene Zufallsquelle: Effekte ziehen nie aus Math.random (daraus würfelt die Spiellogik)
    this.rnd = seeded(31337);
  }

  textSprite(text, color, size = 46) {
    const key = `${text}|${color}|${size}`;
    let s = this.texts.get(key);
    if (!s) {
      if (this.texts.size > 60) this.texts.clear();
      s = makePopText(text, color, size);
      this.texts.set(key, s);
    }
    return s;
  }

  popup(x, y, text, color, size = 46) {
    x = Math.max(200, Math.min(W - 200, x));
    y = Math.max(150, y); // steigt noch ~80 px – oben nicht abschneiden
    this.list.push({ k: 'text', x, y, spr: this.textSprite(text, color, size), life: 1.1, max: 1.1 });
  }

  feathers(x, y, n = 6) {
    for (let i = 0; i < n; i++) {
      const r = this.rnd;
      this.list.push({ k: 'feather', x, y, vx: (r() - 0.5) * 260, vy: -120 - r() * 200, rot: r() * 6, vr: (r() - 0.5) * 6, life: 1.6, max: 1.6, c: r() < 0.3 ? '#f6d64a' : '#b7bdc6' });
    }
  }

  boom(x, y) {
    this.list.push({ k: 'ring', x, y, life: 0.5, max: 0.5 });
    if (!this.eco) this.burst(x, y, ['#FFD23F', '#FF7A3D', '#E8473F', PAPER], 26, { spread: 5.2, speed: 1.2 });
  }

  sparkle(x, y, color = '#ffd34d') {
    if (!this.eco) this.burst(x, y, [color, PAPER], 10, { spread: 3.4, speed: 0.8 });
  }

  /** wie Bits.burst, aber mit der eigenen Zufallsquelle */
  burst(x, y, colors, n, opts) {
    const b = this.bits;
    b.list = [...b.list, ...makeBits(x, y, colors, this.t, n, this.rnd, opts)].slice(-b.max);
  }

  draw(g, dt) {
    this.t += dt;
    const keep = [];
    const base = g.getTransform();
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const a = p.life / p.max;
      if (p.k === 'text') {
        p.y -= 70 * dt;
        g.globalAlpha = Math.min(1, a * 2);
        const pop = a > 0.85 ? 1 + (a - 0.85) * 2 : 1; // knallt kurz auf
        const w = p.spr.w * pop;
        const h = p.spr.h * pop;
        g.drawImage(p.spr.c, p.x - w / 2, p.y - h / 2, w, h);
      } else if (p.k === 'feather') {
        p.vy = Math.min(p.vy + 260 * dt, 90);
        p.vx *= 1 - 1.5 * dt;
        p.x += p.vx * dt + Math.sin(p.life * 6) * 0.8;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        g.globalAlpha = Math.min(1, a * 2);
        g.setTransform(base);
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.drawImage(featherSprite(p.c), -5, -13, 10, 26);
        g.setTransform(base);
      } else if (p.k === 'ring') {
        // Papier-Druckwelle: Tintenring mit hellem Kern, ohne Leuchten
        g.setTransform(base);
        const r = 30 + (1 - a) * 180;
        g.globalAlpha = a;
        g.lineWidth = 14 * a + 4;
        g.strokeStyle = INK;
        g.beginPath();
        g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.stroke();
        g.lineWidth = 8 * a + 2;
        g.strokeStyle = PAPER;
        g.stroke();
      }
    }
    g.setTransform(base);
    g.globalAlpha = 1;
    this.bits.draw(g, this.t);
    this.list = keep;
  }
}

// Kleiner Sprite-Cache für Federn (je Farbe)
const featherSprites = new Map();
function featherSprite(color) {
  let c = featherSprites.get(color);
  if (!c) {
    c = makeCanvas(20, 52);
    const g = c.getContext('2d');
    g.scale(2, 2);
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(5, 13, 4, 12, 0, 0, Math.PI * 2);
    g.fill();
    featherSprites.set(color, c);
  }
  return c;
}

/** Mini-Feuerwerk im Fenster (Silvester-Modus), sehr sparsam. */
export class WindowFireworks {
  constructor() {
    this.parts = [];
    this.next = 1;
    this.rnd = seeded(2027); // nicht Math.random (Zufallsquelle der Spiellogik)
  }

  draw(g, dt) {
    this.next -= dt;
    if (this.next <= 0) {
      const r = this.rnd;
      this.next = 1.2 + r() * 2.2;
      const x = 800 + r() * 320;
      const y = 100 + r() * 90;
      const c = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(r() * 5)];
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        this.parts.push({ x, y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70, life: 1.3, c });
      }
    }
    g.save();
    g.beginPath();
    g.rect(760, 72, 400, 220);
    g.clip();
    const keep = [];
    let key = null;
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      p.vy += 40 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      // Funken einer Rakete haben dieselbe Farbe und Restzeit → ein Pfad je Rakete
      const k = `${p.c}|${Math.min(1, p.life)}`;
      if (k !== key) {
        if (key) g.fill();
        key = k;
        g.globalAlpha = Math.min(1, p.life);
        g.fillStyle = p.c;
        g.beginPath();
      }
      g.rect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    if (key) g.fill();
    g.restore();
    g.globalAlpha = 1;
    this.parts = keep;
  }
}

export { NOTE_COLORS } from './notes.js';
