// Haubenalarm – Vögel, Futter und Partikel. Starre Teile werden einmal vorgerendert und pro Bild nur
// gestempelt. Die Kulissen stehen in rooms.js, bewegliche Kulissenteile in scenes.js.
import { W } from './logic.js';
import { Bits, makeBits, makePopText, INK, PAPER } from '../kit/bits.js';
import { flat } from './flat.js';
import { seeded } from './seeded.js';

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

export function makeCanvas(w, h) {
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

/** Tintenkontur (außen) um den aktuellen Pfad, darüber die Füllung – wie bei allen Figuren der App. */
const LINE = 3;
function inked(g, fill, w = LINE) {
  g.strokeStyle = INK;
  g.lineWidth = w * 2;
  g.lineJoin = 'round';
  g.stroke();
  g.fillStyle = fill;
  g.fill();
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
    return part(`tail${variant % 4}f`, [-96, -66, 2, 38], res, (g) => {
      for (const [a, c] of [[-0.34, dark], [0.24, dark], [-0.05, wing]]) {
        g.save();
        g.translate(-14, -34);
        g.rotate(a);
        g.translate(14, 34);
        g.beginPath();
        g.moveTo(-18, -38);
        g.quadraticCurveTo(-50, -18, -78, -8);
        g.lineTo(-66, 0);
        g.quadraticCurveTo(-34, -12, -8, -28);
        g.closePath();
        inked(g, c, 2.5);
        g.restore();
      }
    });
  }
  return part(`tail${variant % 4}${air ? 'a' : 'g'}`, [air ? -82 : -75, -44, -4, 18], res, (g) => {
    const back = () => {
      g.beginPath();
      g.moveTo(-20, -40);
      g.quadraticCurveTo(-52, -18, air ? -78 : -70, air ? -8 : 10);
      g.lineTo(air ? -66 : -60, air ? -2 : 14);
      g.quadraticCurveTo(-34, -14, -8, -28);
      g.closePath();
    };
    const front = () => {
      g.beginPath();
      g.moveTo(-16, -36);
      g.quadraticCurveTo(-44, -16, -62, 8);
      g.lineTo(-56, 10);
      g.quadraticCurveTo(-32, -12, -8, -30);
      g.closePath();
    };
    front();
    inked(g, wing);
    back();
    inked(g, dark);
    front();
    g.fillStyle = wing;
    g.fill();
  });
}

/** Körper samt Füßen in der Haltung pose (rise | air | stand): ein Stempel statt zwei. */
function bodyPart(variant, pose, res) {
  const [light, dark] = PLUMAGE[variant % 4];
  return part(`body${variant % 4}${pose}`, [-36, -91, 28, 6], res, (g) => {
    feet(g, pose);
    g.beginPath();
    g.ellipse(-4, -48, 27, 40, 0.28, 0, Math.PI * 2);
    inked(g, flat(light, dark));
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.ellipse(6, -42, 14, 26, 0.28, 0, Math.PI * 2);
    g.fill();
  });
}

function wingPart(variant, res) {
  const wing = PLUMAGE[variant % 4][2];
  return part(`wing${variant}`, [-30, -11, 14, 59], res, (g) => {
    g.beginPath();
    g.ellipse(-8, 24, 15, 33, 0.38, 0, Math.PI * 2);
    inked(g, wing, 2.5);
    g.fillStyle = '#f4f4f2';
    g.beginPath();
    g.ellipse(-3, 22, 6, 17, 0.38, 0, Math.PI * 2);
    if (variant === 3) g.ellipse(-14, 15, 7, 13, 0.4, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(27,22,48,0.55)';
    g.lineWidth = 2;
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
  const base = -2.75 + (step / CREST_STEPS) * 1.05;
  const plumes = [2, 1, 0].map((i) => {
    const a = base + i * 0.2;
    const len = 36 - i * 5;
    const [sx, sy] = [4 - i * 3, -110 + i * 2];
    return { i, sx, sy, ex: sx + Math.cos(a) * len, ey: sy + Math.sin(a) * len, cx: sx + Math.cos(a + 0.5) * len * 0.55, cy: sy + Math.sin(a + 0.5) * len * 0.55 };
  });
  // Bild nur so groß wie diese Stellung (jedes durchsichtige Pixel kostet beim Stempeln)
  const xs = plumes.flatMap((p) => [p.sx, p.cx, p.ex]);
  const ys = plumes.flatMap((p) => [p.sy, p.cy, p.ey]);
  const m = 3.5 + LINE + 1;
  const box = [Math.floor(Math.min(...xs) - m), Math.floor(Math.min(...ys) - m), Math.ceil(Math.max(...xs) + m), Math.ceil(Math.max(...ys) + m)];
  return part(`crest${white ? 'w' : 'y'}${step}`, box, res, (g) => {
    // erst die Außenkontur aller drei Federn, dann jede mit feiner Trennlinie zur Nachbarfeder
    const plume = ({ sx, sy, cx, cy, ex, ey }, c, w, from = 0) => {
      // ab from (0 … 1) auf derselben Kurve bis zur Spitze
      const at = (p0, p1, p2) => (1 - from) ** 2 * p0 + 2 * from * (1 - from) * p1 + from ** 2 * p2;
      const mid = (p1, p2) => p1 + (p2 - p1) * from;
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(at(sx, cx, ex), at(sy, cy, ey));
      g.quadraticCurveTo(mid(cx, ex), mid(cy, ey), ex, ey);
      g.stroke();
    };
    for (const p of plumes) plume(p, INK, 7 - p.i + LINE * 2);
    for (const p of plumes) {
      plume(p, INK, 7 - p.i + 2.4);
      plume(p, white ? '#eee' : p.i ? '#d9be3e' : YELLOW, 7 - p.i);
      plume(p, GREY, 4 - p.i, 0.72);
    }
  });
}

/** Kopf mit Halstuch, geschlossenem Schnabel und (Silvester) Partyhut: ein Stempel je Vogel. */
function headPart(variant, color, hat, res) {
  const wing = PLUMAGE[variant % 4][2];
  const white = variant === 2;
  return part(`head${variant}${color}${hat ? 'h' : ''}`, [hat ? -36 : -23, hat ? -157 : -119, 40, -59], res, (g) => {
    scarf(g, color);
    g.beginPath();
    g.arc(6, -92, 23, 0, Math.PI * 2);
    inked(g, flat(white ? '#fff' : '#fff2a0', white ? '#eef2fa' : YELLOW, white ? '#a4afbd' : '#d6b23a'));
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
    beakPath(g, 0);
    if (hat) partyHat(g, color);
  });
}

/** Partyhut in Spielerfarbe (Kopf-Koordinaten, schräg aufgesetzt). */
function partyHat(g, color) {
  g.translate(-8, -112);
  g.rotate(-0.45);
  g.beginPath();
  g.moveTo(-13, 0);
  g.lineTo(13, 0);
  g.lineTo(0, -34);
  g.closePath();
  inked(g, color, 2.5);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.beginPath();
  g.moveTo(-7, -14);
  g.lineTo(7, -14);
  g.lineTo(4.5, -21);
  g.lineTo(-4.5, -21);
  g.fill();
  g.beginPath();
  g.arc(0, -35, 5, 0, Math.PI * 2);
  inked(g, '#ffd34d', 2.5);
}

const FEET = {
  rise: [[[-6, -14], [-15, -9]], [[6, -14], [-3, -9]]], // angezogen, Zehen nach hinten
  air: [[[-6, -14], [-10, -2]], [[6, -14], [4, -2]]],
  stand: [[[-8, -14], [-8, 0], [-16, 1]], [[6, -14], [6, 0], [-2, 1]]],
};
function feet(g, pose) {
  g.lineJoin = 'round';
  for (const [c, w] of [[INK, 8.5], ['#cf9f93', 4]]) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    for (const leg of FEET[pose]) leg.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
}

/** Halstuch in Spielerfarbe (der flatternde Zipfel bleibt ein Pfad). */
function scarf(g, color) {
  g.beginPath();
  g.arc(4, -86, 19, 0.35 * Math.PI, 0.95 * Math.PI);
  for (const [c, w] of [[INK, 8 + LINE * 1.7], [color, 8]]) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke();
  }
}

/** Schnabel, um open Einheiten geöffnet (geschlossen steckt er schon im Kopf-Sprite). */
function beakPath(g, open) {
  g.beginPath();
  g.moveTo(26, -88 + open * 0.2);
  g.quadraticCurveTo(31, -84 + open, 25, -82 + open);
  g.closePath();
  inked(g, '#a98f83', 2.2);
  g.beginPath();
  g.moveTo(25, -98);
  g.quadraticCurveTo(37, -95, 34, -86);
  g.quadraticCurveTo(30, -90, 26, -88);
  g.closePath();
  inked(g, '#d8c1b3', 2.2);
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

  g.lineCap = 'round';
  // Schwanz (wippt um seinen Ansatz)
  const base = g.getTransform();
  g.translate(-16, -35);
  g.rotate(Math.sin(t * 5 - 0.7) * 0.07 + (air ? Math.sin(t * 12) * (sinking ? 0.05 : 0.15) : 0));
  g.translate(16, 35);
  stamp(g, tailPart(variant, air, res, sinking));
  g.setTransform(base);
  // Körper und Füße
  stamp(g, bodyPart(variant, rising ? 'rise' : air ? 'air' : 'stand', res));

  // Flügel (flattert in der Luft)
  const flapA = air ? (b.flap > 0 || b.vy > 0 ? Math.sin(t * 38) * 0.8 - 0.6 : rising ? -0.85 : -0.25) : stunned ? 0.25 : 0;
  g.translate(-6, -72);
  g.rotate(flapA);
  stamp(g, wingPart(variant, res));
  g.setTransform(base);

  // Zipfel des Halstuchs flattert (das Tuch selbst gehört zum Kopf-Sprite)
  g.beginPath();
  g.moveTo(-10, -72);
  g.lineTo(-27, -62 + Math.sin(t * 9) * 3);
  g.lineTo(-20, -55 + Math.sin(t * 9 + 1) * 3);
  g.closePath();
  inked(g, color, 2.5);

  g.translate(4,-85);
  g.rotate(b.whistle ? .13*Math.sin(t*17) : b.eat > 0 ? .25 : !air && !stunned ? Math.max(0, Math.sin(t*1.6+variant)-.72) : 0);
  g.translate(-4,85);
  // Haube (3 Federn) und Kopf mit Wangenfleck
  stamp(g, crestPart(white, crest, res));
  stamp(g, headPart(variant, color, hat, res));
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
  if (open) beakPath(g, open);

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

/** Tintenkontur um einen Kolben: dieselben Körner wie danach die Farben, etwas größer. */
function grainLine(g, seed, n, y0, len, wide, min, q) {
  const rr = seeded(seed);
  g.fillStyle = INK;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const t = rr();
    const y = y0 + t * len;
    const w = Math.sin(t * Math.PI) * wide + min;
    const x = seed === 4711 ? null : (rr() - 0.5) * 2 * w;
    const c = rr();
    // Riesenkolben würfelt erst die Farbe (ein zweites Mal, wenn sie nicht dunkel ist), dann den Ort
    if (x == null && c >= 0.3) rr();
    const px = x ?? (rr() - 0.5) * 2 * w;
    g.moveTo(px + q + 3.5, y);
    g.arc(px, y, q + 3.5, 0, Math.PI * 2);
  }
  g.fill();
}

let SPRITES = null;
export function itemSprites() {
  if (SPRITES) return SPRITES;
  const seed = sprite(40, 56, (g) => {
    // dunkles Korn vor dunkler Wand: ausgeschnitten mit hellem Papierrand
    g.beginPath();
    g.moveTo(0, -23);
    g.quadraticCurveTo(15, -6, 9, 18);
    g.quadraticCurveTo(0, 26, -9, 18);
    g.quadraticCurveTo(-15, -6, 0, -23);
    g.closePath();
    g.lineJoin = 'round';
    for (const [c, w] of [[INK, 10], [PAPER, 5]]) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
    g.fillStyle = '#1f1d22';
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
    grainLine(g, base.length * 31, 90, -42, 82, 18, 4, 4.2);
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
    roundRect(g, -16, -26, 32, 62, 6);
    inked(g, '#c92f36', 4);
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
    grainLine(g, 4711, 170, -60, 116, 28, 6, 5);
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
    g.beginPath();
    g.arc(0, 22, 7, 0, Math.PI * 2);
    inked(g, '#7a5208');
    g.beginPath();
    g.moveTo(-8, -22);
    g.quadraticCurveTo(-24, -14, -26, 18);
    g.lineTo(26, 18);
    g.quadraticCurveTo(24, -14, 8, -22);
    g.closePath();
    inked(g, flat('#ffd34d', '#ffe9a0', '#d9a01f'));
    for (const d of [-1, 1]) {
      g.beginPath();
      g.ellipse(10 * d, -26, 12, 7, 0.4 * d, 0, Math.PI * 2);
      inked(g, '#e0303a', 2.5);
    }
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillRect(-14, -8, 4, 18);
  });
  // Feder: hellblau-weiß
  const featherSp = sprite(50, 110, (g) => {
    g.rotate(0.35);
    g.beginPath();
    g.moveTo(0, -48);
    g.quadraticCurveTo(22, -10, 4, 38);
    g.lineTo(-4, 38);
    g.quadraticCurveTo(-22, -10, 0, -48);
    g.closePath();
    inked(g, flat('#ffffff', '#5fc8ff'));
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
  const side = b.facing >= 0 ? 1 : -1;
  const w = bubbleWidth(b.say.text);
  const x = Math.round(Math.max(8, Math.min(1920 - w - 8, b.x + side * 44 * scale + (side > 0 ? 0 : -w))));
  const y = Math.round(Math.max(minY, Math.min(b.y - 214 * scale, above - SAY_H - 20)));
  const tip = Math.round(Math.max(18, Math.min(w - 18, b.x + side * 30 * scale - x)));
  g.globalAlpha = Math.max(0, Math.min(1, b.say.t * 3, (1.5 - b.say.t) * 8));
  g.drawImage(bubble(b.say.text, w, tip, side), x - 5, y - 5);
  g.globalAlpha = 1;
}

const SAY_H = 46;
const SAY_FONT = "800 28px 'Bricolage Grotesque', 'Nunito', sans-serif";
const bubbles = new Map(); // Text → Breite, Text + Spitze → fertige Blase
let sayProbe = null;
function bubbleWidth(text) {
  let w = bubbles.get(text);
  if (w == null) {
    if (!sayProbe) sayProbe = makeCanvas(1, 1).getContext('2d');
    sayProbe.font = SAY_FONT;
    w = Math.ceil(sayProbe.measureText(text).width) + 30;
    bubbles.set(text, w);
  }
  return w;
}
/** Sprechblase mit Tintenkontur, einmal gemalt; tip = Lage der Spitze ab linker Kante. */
function bubble(text, w, tip, side) {
  const key = `${text}|${tip}|${side}`;
  let c = bubbles.get(key);
  if (c) return c;
  if (bubbles.size > 80) bubbles.clear();
  c = makeCanvas(w + 10, SAY_H + 26);
  const g = c.getContext('2d');
  g.translate(5, 5);
  roundRect(g, 0, 0, w, SAY_H, 18);
  g.moveTo(tip - 9, SAY_H - 2);
  g.lineTo(tip + 9, SAY_H - 2);
  g.lineTo(tip - side * 6, SAY_H + 16);
  g.closePath();
  inked(g, PAPER, 3.5);
  g.fillStyle = INK;
  g.font = SAY_FONT;
  g.textAlign = 'center';
  g.fillText(text, w / 2, 33);
  bubbles.set(key, c);
  return c;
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

export { NOTE_COLORS } from './notes.js';
