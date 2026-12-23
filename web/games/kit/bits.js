// Gemeinsame Canvas-Bausteine der Action-Spiele im Bastel-Stil (Minigolf, Korkenknall, Haubenalarm):
//   • Papierschnipsel als Treffer-/Erfolgs-Partikel – hartes Limit, ein Füllaufruf je Farbe, kein shadowBlur
//   • Namensschild an Figuren: Papierschild mit Tintenrand und hartem Schatten, Name in Spielerfarbe mit
//     Tintenkontur, optional kleine gemalte Zeichen (Krone, Bot-Zahnrad, offline, Glocke, Feder)
// Alles einmal vorgezeichnet (Sprites) und pro Bild nur noch per drawImage/einfachen Pfaden gemalt.

export const INK = '#1B1630';
export const PAPER = '#FFF4DC';
export const SHADOW = 'rgba(14, 12, 34, 0.55)';
export const TAPE = '#FFD23F';
/**
 * Korkenknall/Haubenalarm: Die Bühne unter der 88-px-Kopfleiste ist 1920 × 992 groß, das Spielfeld (Logik)
 * 1920 × 900 und unten bündig. Die Canvas-Ebenen decken die ganze Bühne; über y = 0 liegen SCENE_TOP px
 * Kulisse (gezeichnet mit translate(0, SCENE_TOP), Logik-Koordinaten bleiben unverändert).
 */
export const SCENE_TOP = 92;
const TAU = Math.PI * 2;
const FONT = "'Bricolage Grotesque', 'Nunito', sans-serif";

// ---------- Papierschnipsel ----------
/** Höchstzahl gleichzeitig lebender Schnipsel je Liste (Sparmodus: keine). */
export const BITS_MAX = 60;
export const BITS_LIFE = 1.1;

/**
 * Schnipsel für einen Treffer erzeugen (Rechtecke in den angegebenen Farben, fliegen auf und fallen).
 * @param {number} x @param {number} y Startpunkt
 * @param {string[]} colors
 * @param {number} t0 Startzeit (s)
 * @param {number} [n] Anzahl (wird auf BITS_MAX gekappt)
 */
export function makeBits(x, y, colors, t0, n = 40, rnd = Math.random, { spread = 2.4, speed = 1 } = {}) {
  return Array.from({ length: Math.max(0, Math.min(n, BITS_MAX)) }, (_, i) => {
    const a = -Math.PI / 2 + (rnd() - 0.5) * spread;
    const v = (260 + rnd() * 320) * speed;
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rnd() * TAU, vr: (rnd() - 0.5) * 14, w: 8 + rnd() * 8, h: 5 + rnd() * 4, color: colors[i % colors.length], t0 };
  });
}

const byColor = new Map(); // Farbe → Schnipsel des laufenden Bildes
const inUse = [];

/**
 * Schnipsel zeichnen (ein Pfad je Farbe). Gibt die noch lebenden zurück.
 * u = Einheiten je Bildschirm-Pixel (Golf zeichnet in Spielfeld-Koordinaten), sonst 1.
 */
export function drawBits(g, list, t, u = 1) {
  if (!list?.length) return list;
  // Nach Farbe sortieren, ohne je Bild neue Listen anzulegen (abgelaufene fehlen einfach)
  let old = 0;
  for (const p of list) {
    if (t - p.t0 >= BITS_LIFE) {
      old++;
      continue;
    }
    let ps = byColor.get(p.color);
    if (!ps) byColor.set(p.color, (ps = []));
    if (!ps.length) inUse.push(p.color);
    ps.push(p);
  }
  for (const color of inUse) {
    const ps = byColor.get(color);
    g.fillStyle = color;
    g.beginPath();
    for (const p of ps) {
      const age = Math.max(0, t - p.t0);
      const x = p.x + p.vx * age * u;
      const y = p.y + (p.vy * age + 520 * age * age) * u;
      const r = p.rot + p.vr * age;
      const c = Math.cos(r);
      const s = Math.sin(r);
      const w = (p.w / 2) * u;
      const h = (p.h / 2) * u;
      g.moveTo(x + c * w - s * h, y + s * w + c * h);
      g.lineTo(x - c * w - s * h, y - s * w + c * h);
      g.lineTo(x - c * w + s * h, y - s * w - c * h);
      g.lineTo(x + c * w + s * h, y + s * w - c * h);
      g.closePath();
    }
    g.fill();
    ps.length = 0;
  }
  inUse.length = 0;
  return old ? list.filter((p) => t - p.t0 < BITS_LIFE) : list;
}

/** Schnipsel-Vorrat mit festem Deckel: neue verdrängen die ältesten. */
export class Bits {
  constructor(max = BITS_MAX) {
    this.max = max;
    this.list = [];
  }

  burst(x, y, colors, t, n = 16, opts) {
    this.list = [...this.list.filter((p) => t - p.t0 < BITS_LIFE), ...makeBits(x, y, colors, t, n, Math.random, opts)].slice(-this.max);
  }

  draw(g, t, u = 1) {
    this.list = drawBits(g, this.list, t, u);
  }

  clear() {
    this.list = [];
  }
}

// ---------- kleine gemalte Zeichen ----------
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
export { rr as roundRect };

function inked(g, fill, lw) {
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.stroke();
}

/**
 * Kleines Zeichen in ein Quadrat der Kantenlänge s (links oben x/y), Tintenrand.
 * kind: crown | bot | off | bell | feather | star
 */
export function drawMark(g, kind, x, y, s, accent = TAPE) {
  const k = s / 64;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  const lw = 5;
  if (kind === 'crown') {
    g.beginPath();
    g.moveTo(8, 48); g.lineTo(5, 18); g.lineTo(19, 30); g.lineTo(32, 10); g.lineTo(45, 30); g.lineTo(59, 18); g.lineTo(56, 48);
    g.closePath();
    inked(g, accent, lw);
    rr(g, 8, 46, 48, 11, 2);
    inked(g, '#E8473F', lw);
  } else if (kind === 'bot') {
    // Zahnrad
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const r = i % 2 ? 22 : 29;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.closePath();
    inked(g, '#CFD3E6', lw);
    g.beginPath();
    g.arc(32, 32, 9, 0, TAU);
    inked(g, PAPER, 4);
  } else if (kind === 'off') {
    g.lineCap = 'round';
    for (const [w, c] of [[12, INK], [6, '#FFB020']]) {
      g.lineWidth = w;
      g.strokeStyle = c;
      g.beginPath();
      g.arc(32, 50, 34, -Math.PI * 0.78, -Math.PI * 0.22);
      g.moveTo(32 + Math.cos(-Math.PI * 0.75) * 20, 50 + Math.sin(-Math.PI * 0.75) * 20);
      g.arc(32, 50, 20, -Math.PI * 0.75, -Math.PI * 0.25);
      g.stroke();
    }
    g.beginPath();
    g.arc(32, 50, 6, 0, TAU);
    inked(g, '#FFB020', 4);
    g.strokeStyle = INK;
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(10, 8); g.lineTo(54, 58);
    g.stroke();
    g.strokeStyle = '#E8473F';
    g.lineWidth = 6;
    g.stroke();
  } else if (kind === 'bell') {
    g.beginPath();
    g.moveTo(14, 48); g.quadraticCurveTo(14, 12, 32, 12); g.quadraticCurveTo(50, 12, 50, 48); g.closePath();
    inked(g, accent, lw);
    g.beginPath();
    g.arc(32, 52, 6, 0, TAU);
    inked(g, '#E8473F', 4);
  } else if (kind === 'feather') {
    g.beginPath();
    g.moveTo(14, 56); g.bezierCurveTo(10, 28, 30, 8, 54, 6); g.bezierCurveTo(52, 32, 36, 52, 14, 56);
    inked(g, '#7FD8FF', lw);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(14, 56); g.lineTo(44, 18);
    g.stroke();
  } else {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 13 : 28;
      g.lineTo(32 + Math.cos(a) * r, 34 + Math.sin(a) * r);
    }
    g.closePath();
    inked(g, accent, lw);
  }
  g.restore();
}

// ---------- Namensschild ----------
let probe = null;
function measure(text, font) {
  if (probe == null) probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  return probe.measureText(text).width;
}

/**
 * Namensschild als Sprite (Papier, Tintenrand, harter Schatten, Name in Spielerfarbe mit Tintenkontur).
 * Ankerpunkt: Mitte unten des Schilds (ohne Schatten) → { c, ax, ay, w, h } in CSS-Pixeln (Canvas ist k-fach).
 * @param {{marks?:string[], size?:number, maxW?:number, tilt?:number, accent?:string}} [o]
 *   marks: kleine Zeichen links vom Namen (crown, bot, off, bell, feather)
 */
export function makeNameTag(name, color, k = 1, { marks = [], size = 30, maxW = 300, tilt = 0, accent = TAPE } = {}) {
  const font = `800 ${size}px ${FONT}`;
  const label = String(name ?? '');
  const tw = Math.min(maxW, measure(label, font));
  const ms = Math.round(size * 1.05);
  const mw = marks.length ? marks.length * (ms + 4) + 2 : 0;
  const padX = Math.round(size * 0.5);
  const h = Math.round(size * 1.55);
  const w = Math.ceil(tw + mw + padX * 2);
  const sx = 5;
  const sy = 6;
  const pad = 6;
  const W = w + sx + pad * 2;
  const H = h + sy + pad * 2 + Math.abs(tilt) * w; // Platz für leichte Drehung
  const c = document.createElement('canvas');
  c.width = Math.ceil(W * k);
  c.height = Math.ceil(H * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  g.translate(pad + w / 2, pad + (H - sy - pad * 2) / 2);
  if (tilt) g.rotate(tilt);
  g.translate(-w / 2, -h / 2);
  // harter Schatten
  rr(g, sx, sy, w, h, 7);
  g.fillStyle = SHADOW;
  g.fill();
  rr(g, 0, 0, w, h, 7);
  g.fillStyle = PAPER;
  g.fill();
  g.lineWidth = 3.5;
  g.strokeStyle = INK;
  g.stroke();
  // Farbstreifen unten (Wiedererkennung auch bei hellen Spielerfarben)
  g.save();
  rr(g, 0, 0, w, h, 7);
  g.clip();
  g.fillStyle = color;
  g.fillRect(0, h - 7, w, 7);
  g.restore();
  g.beginPath();
  g.moveTo(0, h - 7);
  g.lineTo(w, h - 7);
  g.lineWidth = 2.5;
  g.stroke();
  let x = padX;
  for (const m of marks) {
    drawMark(g, m, x, (h - 7 - ms) / 2, ms, accent);
    x += ms + 4;
  }
  g.font = font;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(5, size * 0.22);
  g.strokeStyle = INK;
  const ty = (h - 7) / 2 + size * 0.04;
  g.strokeText(label, x + (marks.length ? 2 : 0), ty, tw);
  g.fillStyle = color;
  g.fillText(label, x + (marks.length ? 2 : 0), ty, tw);
  return { c, w: W, h: H, ax: pad + w / 2, ay: H - pad - sy };
}

/** Schild zeichnen: Mitte unten auf (x, y). */
export function drawNameTag(g, tag, x, y, alpha = 1) {
  if (!tag) return;
  if (alpha !== 1) g.globalAlpha = alpha;
  g.drawImage(tag.c, x - tag.ax, y - tag.ay, tag.w, tag.h);
  if (alpha !== 1) g.globalAlpha = 1;
}

/**
 * Zwischenspeicher für Schilder (Text ändert sich selten): neu nur bei anderem Schlüssel.
 * Nach dem Laden der Schrift (document.fonts.ready) leeren – sonst bleibt die Ersatzschrift.
 */
export class TagCache {
  constructor(max = 48) {
    this.max = max;
    this.map = new Map();
    document.fonts?.ready?.then(() => this.map.clear());
  }

  get(name, color, k, o = {}) {
    const key = `${name}|${color}|${k}|${(o.marks ?? []).join(',')}|${o.size ?? 30}|${o.tilt ?? 0}|${o.accent ?? ''}`;
    let t = this.map.get(key);
    if (t) {
      // zuletzt benutzt ans Ende: verdrängt wird das am längsten nicht gebrauchte Schild (LRU)
      this.map.delete(key);
    } else {
      if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
      t = makeNameTag(name, color, k, o);
    }
    this.map.set(key, t);
    return t;
  }
}

/**
 * Text-Sprite für Treffer-Zahlen („+5“): Display-Schrift, Füllung in Farbe, dicke Tintenkontur und harter
 * Schatten – einmal gerastert, pro Bild nur skaliert/verschoben.
 * plate = Farbe eines Papierschilds hinter dem Text (Tintenrand, harter Schatten) – für Warnungen, die vor
 * jedem Hintergrund lesbar bleiben müssen (z. B. „Ladehemmung!“ vor bunten Ballons).
 */
export function makePopText(text, color, size, k = 1, { plate = null } = {}) {
  const font = `800 ${size}px ${FONT}`;
  const tw = measure(text, font);
  const lw = plate ? Math.max(4, size * 0.12) : Math.max(6, size * 0.16);
  const padX = plate ? size * 0.45 : 0;
  const padY = plate ? size * 0.12 : 0;
  const W = Math.ceil(tw + lw * 2 + 10 + padX * 2);
  const H = Math.ceil(size * 1.3 + lw * 2 + padY * 2);
  const c = document.createElement('canvas');
  c.width = Math.ceil(W * k);
  c.height = Math.ceil(H * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const x = W / 2 - 2;
  const y = H / 2;
  if (plate) {
    const pw = W - 8;
    const ph = H - 8;
    g.fillStyle = SHADOW;
    rr(g, 6, 7, pw - 2, ph - 2, 10);
    g.fill();
    rr(g, 2, 2, pw - 2, ph - 2, 10);
    g.fillStyle = plate;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = INK;
    g.stroke();
    g.lineWidth = lw;
    g.strokeText(text, x, y + 1);
    g.fillStyle = color;
    g.fillText(text, x, y + 1);
    return { c, w: W, h: H };
  }
  g.lineWidth = lw;
  g.strokeStyle = SHADOW;
  g.strokeText(text, x + 4, y + 5);
  g.fillStyle = SHADOW;
  g.fillText(text, x + 4, y + 5);
  g.strokeStyle = INK;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
  return { c, w: W, h: H };
}
