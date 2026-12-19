// Avatar-Kunst für TV und Handy: gezeichnete Standard-Figuren (deterministisch aus Name + Farbe),
// Sticker (werden zu normalen Strichen → altes Datenformat bleibt gültig) und Farbhilfen.
// Reine Logik ist ohne DOM testbar; nur paintAvatar() braucht einen Canvas-2D-Kontext.

/** Hintergrund gemalter Avatare, wenn keiner gewählt wurde (wie bisher). */
export const DEFAULT_BG = '#fffdf7';
/** Wählbare Hintergründe im Avatar-Editor (null = Spielerfarbe, hell). */
export const AVATAR_BGS = [DEFAULT_BG, null, '#ffd9e8', '#d6efff', '#dcf7d0', '#fff0b3', '#e4dcff', '#26305e'];

// ---- Farben ---------------------------------------------------------------------------

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  const n = m ? parseInt(m[1], 16) : 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  const c = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Mischt a nach b (t = 0 → a, t = 1 → b). */
export function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}

export const lighten = (c, t) => mix(c, '#ffffff', t);
export const darken = (c, t) => mix(c, '#000000', t);

/** Hintergrund eines gemalten Avatars (null im Editor = helle Spielerfarbe). */
export function resolveBg(bg, playerColor) {
  if (bg === null) return lighten(playerColor, 0.55);
  return /^#[0-9a-f]{6}$/i.test(String(bg ?? '')) ? bg : DEFAULT_BG;
}

// ---- Zufall (deterministisch) -------------------------------------------------------------

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Standard-Figur ---------------------------------------------------------------------

const SKINS = ['#ffdbc2', '#f6c7a1', '#e8b088', '#c98d62', '#a86d45', '#7c4f31', '#ffe3b8'];
const HAIR_COLORS = ['#2b1b12', '#4a2c1a', '#7a4a24', '#c88a3e', '#e8c26a', '#9b9b9b', '#b8432f', '#2a2a3a'];
const FUN_HAIR = ['#ff5fa2', '#33d6e0', '#7b6cff', '#7be35a'];
export const HAIR_STYLES = ['short', 'curly', 'bun', 'long', 'spiky', 'bald', 'beanie', 'side'];
export const EYES = ['dots', 'happy', 'wink', 'big', 'shades'];
export const MOUTHS = ['smile', 'grin', 'o', 'smirk', 'tongue'];
export const EXTRAS = ['none', 'blush', 'freckles', 'beard', 'moustache', 'glasses', 'earring'];

/**
 * Bauplan einer Standard-Figur – gleicher Name + Farbe ergibt immer dieselbe Figur.
 * @returns {{skin:string, hair:string, hairColor:string, eyes:string, mouth:string, extra:string, shirt:string, tilt:number, confetti:{x:number,y:number,r:number,c:string}[]}}
 */
export function faceSpec(name, color) {
  const r = rng(hash(`${String(name ?? '').trim().toLowerCase()}|${String(color ?? '').toLowerCase()}`));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const hair = pick(HAIR_STYLES);
  const funHair = r() < 0.18;
  const confetti = Array.from({ length: 7 }, () => ({
    x: r(), y: r() * 0.55, r: 0.008 + r() * 0.012,
    c: pick(['#ffffff', '#ffe27a', lighten(color, 0.6), darken(color, 0.25)]),
  }));
  return {
    skin: pick(SKINS),
    hair,
    hairColor: funHair ? pick(FUN_HAIR) : pick(HAIR_COLORS),
    eyes: pick(EYES),
    mouth: pick(MOUTHS),
    extra: pick(EXTRAS),
    hatColor: pick(['#e8423f', '#2d8cf0', '#26305e', '#f39c12', '#9b59b6', '#2ecc71']),
    shirt: pick([darken(color, 0.35), '#26305e', '#f4f4f8', '#2b2b33', mix(color, '#7b6cff', 0.6)]),
    tilt: Math.round((r() - 0.5) * 10) / 100, // leichte Kopfneigung (rad)
    confetti,
  };
}

/** Malt eine Standard-Figur in ein Quadrat der Kantenlänge S. */
export function paintFace(g, spec, color, S) {
  const u = (v) => v * S;
  // Hintergrund: Verlauf in der Spielerfarbe + etwas Konfetti
  const bg = g.createRadialGradient(u(0.5), u(0.32), u(0.05), u(0.5), u(0.5), u(0.72));
  bg.addColorStop(0, lighten(color, 0.45));
  bg.addColorStop(0.6, color);
  bg.addColorStop(1, darken(color, 0.35));
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);
  for (const c of spec.confetti) {
    g.fillStyle = c.c;
    g.globalAlpha = 0.55;
    g.beginPath();
    g.arc(u(c.x), u(c.y), u(c.r), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // Schultern / Oberteil
  g.fillStyle = spec.shirt;
  g.beginPath();
  g.ellipse(u(0.5), u(1.04), u(0.36), u(0.26), 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = darken(spec.skin, 0.12);
  g.fillRect(u(0.44), u(0.66), u(0.12), u(0.14)); // Hals
  g.fillStyle = lighten(spec.shirt, 0.18);
  g.beginPath(); // Kragen
  g.moveTo(u(0.4), u(0.8));
  g.quadraticCurveTo(u(0.5), u(0.9), u(0.6), u(0.8));
  g.lineTo(u(0.58), u(0.79));
  g.quadraticCurveTo(u(0.5), u(0.86), u(0.42), u(0.79));
  g.fill();

  g.save();
  g.translate(u(0.5), u(0.47));
  g.rotate(spec.tilt);
  g.translate(-u(0.5), -u(0.47));

  const hx = u(0.5);
  const hy = u(0.47);
  const hr = u(0.235);
  // Haare hinter dem Kopf
  g.fillStyle = spec.hairColor;
  if (spec.hair === 'long') {
    g.beginPath();
    g.moveTo(hx - hr * 1.12, hy - hr * 0.1);
    g.quadraticCurveTo(hx - hr * 1.25, hy + hr * 1.3, hx - hr * 0.6, hy + hr * 1.25);
    g.lineTo(hx + hr * 0.6, hy + hr * 1.25);
    g.quadraticCurveTo(hx + hr * 1.25, hy + hr * 1.3, hx + hr * 1.12, hy - hr * 0.1);
    g.arc(hx, hy - hr * 0.1, hr * 1.12, 0, Math.PI, true);
    g.fill();
  } else if (spec.hair === 'bun') {
    g.beginPath();
    g.arc(hx, hy - hr * 1.12, hr * 0.42, 0, Math.PI * 2);
    g.fill();
  }
  // Ohren
  g.fillStyle = darken(spec.skin, 0.06);
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(hx + s * hr * 0.98, hy + hr * 0.08, hr * 0.17, hr * 0.22, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (spec.extra === 'earring') {
    g.fillStyle = '#ffd34d';
    g.beginPath();
    g.arc(hx + hr * 1.0, hy + hr * 0.36, hr * 0.08, 0, Math.PI * 2);
    g.fill();
  }
  // Kopf mit leichter Schattierung
  const sk = g.createRadialGradient(hx - hr * 0.3, hy - hr * 0.4, hr * 0.1, hx, hy, hr * 1.1);
  sk.addColorStop(0, lighten(spec.skin, 0.18));
  sk.addColorStop(1, darken(spec.skin, 0.08));
  g.fillStyle = sk;
  g.beginPath();
  g.ellipse(hx, hy, hr, hr * 1.06, 0, 0, Math.PI * 2);
  g.fill();

  // Bart unter dem Mund
  if (spec.extra === 'beard') {
    g.fillStyle = spec.hairColor;
    g.beginPath();
    g.moveTo(hx - hr * 0.98, hy + hr * 0.05);
    g.quadraticCurveTo(hx - hr * 0.9, hy + hr * 1.25, hx, hy + hr * 1.22);
    g.quadraticCurveTo(hx + hr * 0.9, hy + hr * 1.25, hx + hr * 0.98, hy + hr * 0.05);
    g.quadraticCurveTo(hx + hr * 0.6, hy + hr * 0.75, hx, hy + hr * 0.62);
    g.quadraticCurveTo(hx - hr * 0.6, hy + hr * 0.75, hx - hr * 0.98, hy + hr * 0.05);
    g.fill();
  }

  // Haare oben
  paintHair(g, spec, hx, hy, hr);

  // Wangen / Sommersprossen
  if (spec.extra === 'blush' || spec.mouth === 'grin') {
    g.fillStyle = 'rgba(255, 92, 120, 0.32)';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(hx + s * hr * 0.58, hy + hr * 0.34, hr * 0.18, hr * 0.11, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (spec.extra === 'freckles') {
    g.fillStyle = darken(spec.skin, 0.3);
    for (const s of [-1, 1]) {
      for (const [dx, dy] of [[0.45, 0.25], [0.58, 0.32], [0.5, 0.4], [0.64, 0.22]]) {
        g.beginPath();
        g.arc(hx + s * hr * dx, hy + hr * dy, hr * 0.035, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  paintEyes(g, spec, hx, hy, hr);

  // Nase
  g.strokeStyle = darken(spec.skin, 0.22);
  g.lineWidth = hr * 0.07;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(hx, hy + hr * 0.18, hr * 0.1, Math.PI * 0.15, Math.PI * 0.85);
  g.stroke();

  if (spec.extra === 'moustache') {
    g.fillStyle = spec.hairColor;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(hx + s * hr * 0.2, hy + hr * 0.42, hr * 0.24, hr * 0.09, s * -0.25, 0, Math.PI * 2);
      g.fill();
    }
  }
  paintMouth(g, spec, hx, hy, hr);
  g.restore();
}

function paintHair(g, spec, hx, hy, hr) {
  const c = spec.hairColor;
  g.fillStyle = c;
  switch (spec.hair) {
    case 'bald': {
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.ellipse(hx - hr * 0.35, hy - hr * 0.65, hr * 0.22, hr * 0.1, -0.5, 0, Math.PI * 2);
      g.fill();
      return;
    }
    case 'beanie': {
      g.fillStyle = spec.hatColor;
      g.beginPath();
      g.arc(hx, hy - hr * 0.36, hr * 1.04, Math.PI, 0);
      g.fill();
      g.fillStyle = darken(spec.hatColor, 0.2);
      g.fillRect(hx - hr * 1.08, hy - hr * 0.5, hr * 2.16, hr * 0.27);
      g.fillStyle = 'rgba(255,255,255,0.25)';
      for (let i = 0; i < 7; i++) g.fillRect(hx - hr * 0.98 + i * hr * 0.3, hy - hr * 0.48, hr * 0.08, hr * 0.23);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(hx, hy - hr * 1.42, hr * 0.2, 0, Math.PI * 2);
      g.fill();
      return;
    }
    case 'curly': {
      for (let i = 0; i < 9; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        g.beginPath();
        g.arc(hx + Math.cos(a) * hr * 0.92, hy - hr * 0.12 + Math.sin(a) * hr * 0.95, hr * 0.3, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    case 'spiky': {
      g.beginPath();
      g.moveTo(hx - hr * 1.0, hy - hr * 0.2);
      const n = 6;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = Math.PI + t * Math.PI;
        g.lineTo(hx + Math.cos(a) * hr * 1.0, hy - hr * 0.25 + Math.sin(a) * hr * 0.95);
        if (i < n) {
          const m = Math.PI + (t + 0.5 / n) * Math.PI;
          g.lineTo(hx + Math.cos(m) * hr * 1.35, hy - hr * 0.25 + Math.sin(m) * hr * 1.3);
        }
      }
      g.quadraticCurveTo(hx, hy - hr * 0.45, hx - hr * 1.0, hy - hr * 0.2);
      g.fill();
      return;
    }
    case 'side': {
      g.beginPath();
      g.moveTo(hx - hr * 1.04, hy + hr * 0.1);
      g.arc(hx, hy - hr * 0.05, hr * 1.06, Math.PI * 1.02, Math.PI * 1.98);
      g.quadraticCurveTo(hx + hr * 0.2, hy - hr * 0.55, hx - hr * 0.55, hy - hr * 0.2);
      g.quadraticCurveTo(hx - hr * 0.85, hy - hr * 0.05, hx - hr * 1.04, hy + hr * 0.1);
      g.fill();
      return;
    }
    default: { // short, long, bun: Haaransatz mit Pony
      g.beginPath();
      g.arc(hx, hy - hr * 0.08, hr * 1.06, Math.PI * 1.0, Math.PI * 2.0);
      g.quadraticCurveTo(hx + hr * 0.7, hy - hr * 0.62, hx + hr * 0.1, hy - hr * 0.48);
      g.quadraticCurveTo(hx - hr * 0.55, hy - hr * 0.4, hx - hr * 1.06, hy - hr * 0.08);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.beginPath();
      g.ellipse(hx - hr * 0.35, hy - hr * 0.78, hr * 0.3, hr * 0.09, -0.35, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function paintEyes(g, spec, hx, hy, hr) {
  const ex = hr * 0.38;
  const ey = hy - hr * 0.05;
  const ink = '#1d1d2c';
  g.lineCap = 'round';
  if (spec.eyes === 'shades') {
    g.fillStyle = '#15151f';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(hx + s * ex, ey, hr * 0.3, hr * 0.2, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#15151f';
    g.lineWidth = hr * 0.08;
    g.beginPath();
    g.moveTo(hx - ex + hr * 0.25, ey - hr * 0.06);
    g.lineTo(hx + ex - hr * 0.25, ey - hr * 0.06);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(hx + s * ex - hr * 0.1, ey - hr * 0.07, hr * 0.08, hr * 0.04, -0.4, 0, Math.PI * 2);
      g.fill();
    }
    return;
  }
  // Augenbrauen
  g.strokeStyle = darken(spec.hairColor, 0.1);
  g.lineWidth = hr * 0.07;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(hx + s * (ex - hr * 0.15), ey - hr * 0.28);
    g.quadraticCurveTo(hx + s * ex, ey - hr * (spec.eyes === 'big' ? 0.4 : 0.36), hx + s * (ex + hr * 0.16), ey - hr * 0.27);
    g.stroke();
  }
  g.strokeStyle = ink;
  g.lineWidth = hr * 0.08;
  for (const s of [-1, 1]) {
    const x = hx + s * ex;
    const closed = spec.eyes === 'happy' || (spec.eyes === 'wink' && s === 1);
    if (closed) {
      g.beginPath();
      g.arc(x, ey + hr * 0.04, hr * 0.11, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
      continue;
    }
    if (spec.eyes === 'big') {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(x, ey, hr * 0.15, hr * 0.18, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, ey + (spec.eyes === 'big' ? hr * 0.03 : 0), hr * 0.085, hr * 0.1, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(x - hr * 0.03, ey - hr * 0.03, hr * 0.03, 0, Math.PI * 2);
    g.fill();
  }
  if (spec.extra === 'glasses') {
    g.strokeStyle = '#26232e';
    g.lineWidth = hr * 0.06;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(hx + s * ex, ey, hr * 0.24, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(hx - ex + hr * 0.24, ey);
    g.quadraticCurveTo(hx, ey - hr * 0.1, hx + ex - hr * 0.24, ey);
    g.stroke();
  }
}

function paintMouth(g, spec, hx, hy, hr) {
  const my = hy + hr * 0.52;
  g.strokeStyle = '#5a2330';
  g.fillStyle = '#5a2330';
  g.lineWidth = hr * 0.08;
  g.lineCap = 'round';
  switch (spec.mouth) {
    case 'grin':
    case 'tongue': {
      g.beginPath();
      g.moveTo(hx - hr * 0.34, my - hr * 0.06);
      g.quadraticCurveTo(hx, my + hr * 0.5, hx + hr * 0.34, my - hr * 0.06);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(hx - hr * 0.28, my - hr * 0.04);
      g.lineTo(hx + hr * 0.28, my - hr * 0.04);
      g.lineTo(hx + hr * 0.22, my + hr * 0.06);
      g.lineTo(hx - hr * 0.22, my + hr * 0.06);
      g.fill();
      if (spec.mouth === 'tongue') {
        g.fillStyle = '#ff6f8a';
        g.beginPath();
        g.ellipse(hx + hr * 0.06, my + hr * 0.2, hr * 0.13, hr * 0.12, 0, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    case 'o':
      g.beginPath();
      g.ellipse(hx, my + hr * 0.06, hr * 0.1, hr * 0.13, 0, 0, Math.PI * 2);
      g.fill();
      return;
    case 'smirk':
      g.beginPath();
      g.moveTo(hx - hr * 0.22, my + hr * 0.06);
      g.quadraticCurveTo(hx + hr * 0.05, my + hr * 0.16, hx + hr * 0.28, my - hr * 0.04);
      g.stroke();
      return;
    default:
      g.beginPath();
      g.arc(hx, my - hr * 0.12, hr * 0.28, Math.PI * 0.2, Math.PI * 0.8);
      g.stroke();
  }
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

/**
 * Malt einen Avatar (gemalt oder Standard-Figur) in ein S×S-Quadrat.
 * @param {{name:string,color:string,avatar?:{strokes:any[],bg?:string}|null}} p
 */
export function paintAvatar(g, p, S) {
  if (p.avatar?.strokes?.length) {
    g.fillStyle = resolveBg(p.avatar.bg, p.color);
    g.fillRect(0, 0, S, S);
    paintStrokes(g, p.avatar.strokes, S);
  } else {
    paintFace(g, faceSpec(p.name, p.color), p.color, S);
  }
}

/** Cache-Schlüssel: ändert sich, sobald sich am Bild etwas ändern würde. */
export function avatarKey(p) {
  if (p.avatar?.strokes?.length) {
    const s = JSON.stringify(p.avatar.strokes);
    return `d:${s.length}:${hash(s)}:${p.avatar.bg ?? ''}:${p.color}`;
  }
  return `f:${String(p.name ?? '').trim().toLowerCase()}:${p.color}`;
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
