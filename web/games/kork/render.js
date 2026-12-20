// Korkenknall – Grafik im Bastel-Stil: Dachterrasse bei Nacht als Papier-Collage (flächig, Tintenrand,
// harter Schatten, keine Verläufe/kein Leuchten). Kulisse wird einmal gemalt, alle Ziele/Flaschen/Korken
// sind vorgerenderte Sprites; pro Bild nur drawImage, ein paar Pfade und die Papierschnipsel (hartes Limit).
// Ziele und Korken sind größer gezeichnet als früher (aus 3 m lesbar); die Trefferkreise der Logik
// (logic.js TARGETS/CORK_R) bleiben unverändert – die Zeichnung reicht etwa bis zum Trefferkreis + Korken.
import { W, H, BASE_Y, BOTTLE_H, tiltOf, muzzle, trajectory } from './logic.js';
import { Bits, makePopText, INK, PAPER, SHADOW, SCENE_TOP } from '../kit/bits.js';

const TAU = Math.PI * 2;
/** Einblendungen: Lebensdauer (s) und Anstieg (px) über diese Zeit */
const POP_LIFE = 1.2;
const POP_RISE = 84;
const FONT = "'Bricolage Grotesque', 'Nunito', sans-serif";
/** Ballonfarben (Papier), bewusst nicht die Spielerfarben. */
export const BALLOON_COLORS = ['#E8473F', '#4FA8F0', '#3FBF7F', '#9B7BE0', '#FF9D3D'];
const GOLD = '#FFD23F';
/** Zeichenmaßstab der Ziele gegenüber den Trefferkreisen. */
const SC = 1.2;
const SKY = '#161B4A';

export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function canvas(w, h) {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/**
 * Sprite mit hartem Schatten: paint(g) malt um den Mittelpunkt, der Schatten ist die eingefärbte Silhouette
 * (einmal beim Erzeugen, nie pro Bild).
 */
function sprite(w, h, paint, { sx = 5, sy = 6 } = {}) {
  const art = canvas(w, h);
  const a = art.getContext('2d');
  a.translate(w / 2 - sx / 2, h / 2 - sy / 2);
  a.lineJoin = 'round';
  a.lineCap = 'round';
  paint(a);
  const out = canvas(w, h);
  const g = out.getContext('2d');
  if (sx || sy) {
    const sh = canvas(w, h);
    const s = sh.getContext('2d');
    s.drawImage(art, 0, 0);
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = SHADOW;
    s.fillRect(0, 0, w, h);
    g.drawImage(sh, sx, sy);
  }
  g.drawImage(art, 0, 0);
  return out;
}

/** Fläche + Tintenrand für den aktuellen Pfad. */
function ink(g, fill, lw = 4) {
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.stroke();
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

function starPath(g, x, y, r, inner = 0.48, n = 5, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

// ---- Kulisse ------------------------------------------------------------------------------------

/** Jahreszahl für das Saison-Schild (ab Dezember das kommende Jahr). */
export function signYear(now = new Date()) {
  return now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);
}

/**
 * Ganze Kulisse einmal malen (deckend): Himmel, Papiersterne, Mond, Skyline in zwei Papierlagen mit
 * Fernsehturm, Lichterkette, Brüstung und Theke. In der Saison zusätzlich Wimpel, Schild „PROSIT …!“
 * und Konfetti auf der Theke.
 * top = Höhe der Kulisse über dem Spielfeld (y < 0, siehe SCENE_TOP): Himmel und Sterne reichen bis
 * dorthin, Lichterkette und Wimpel hängen von der Oberkante.
 */
export function paintScene(g, { season = false, year = null, top = 0 } = {}) {
  const r = seeded(2027);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // Himmel in drei flachen Papierlagen (keine Verläufe)
  g.fillStyle = SKY;
  g.fillRect(0, -top, W, H + top);
  g.fillStyle = '#1C2257';
  g.beginPath();
  g.moveTo(0, 300);
  for (let x = 0; x <= W; x += 160) g.lineTo(x, 300 + Math.sin(x / 260) * 18);
  g.lineTo(W, H);
  g.lineTo(0, H);
  g.fill();
  g.fillStyle = '#242A63';
  g.beginPath();
  g.moveTo(0, 520);
  for (let x = 0; x <= W; x += 160) g.lineTo(x, 520 + Math.cos(x / 300) * 16);
  g.lineTo(W, H);
  g.lineTo(0, H);
  g.fill();
  // Papiersterne und Pünktchen (wenige, ruhige Flugzone)
  g.fillStyle = PAPER;
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = r() * 520;
    g.globalAlpha = 0.35 + r() * 0.5;
    g.fillRect(x, y, 3, 3);
  }
  // eigener Zufall für den Himmel über dem Spielfeld (der Rest der Kulisse bleibt unverändert)
  const rt = seeded(92);
  for (let i = 0; i < Math.round(top / 7); i++) {
    g.globalAlpha = 0.35 + rt() * 0.5;
    g.fillRect(rt() * W, -top + rt() * top, 3, 3);
  }
  g.globalAlpha = 1;
  for (let i = 0; i < 9; i++) {
    const x = 80 + r() * (W - 160);
    const y = 40 + r() * 230;
    starPath(g, x, y, 9 + r() * 5);
    ink(g, '#FFE9A8', 2.5);
  }
  // Mond: Papierkreis mit Kratern und hartem Schatten
  g.fillStyle = SHADOW;
  g.beginPath();
  g.arc(1726, 218, 52, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(1720, 210, 52, 0, TAU);
  ink(g, '#FFF1C2', 4);
  for (const [dx, dy, rr] of [[-16, -12, 10], [14, 16, 8], [18, -18, 6]]) {
    g.beginPath();
    g.arc(1720 + dx, 210 + dy, rr, 0, TAU);
    g.fillStyle = '#E9D59A';
    g.fill();
  }
  // Skyline: hintere Lage ruhig (kaum Fenster), vordere Lage mit gedämpften Fenstern
  skyline(g, r, 690, '#2B2F6E', '#3E4386', 0.05, 230);
  tvTower(g, 486, 720);
  skyline(g, r, 760, '#1A1B45', '#C9A64A', 0.16, 150);

  // Lichterkette (und Wimpel) hängen von der Oberkante der Bühne
  const hang = -top;
  if (season) bunting(g, r, hang);
  lightString(g, [[0, hang + 66], [480, hang + 146], [960, hang + 66], [1440, hang + 146], [1920, hang + 66]], season);
  // Saison-Schild über der Ansagen-Mitte (Countdown-Scheibe), nicht dahinter
  if (season) sign(g, 960, 172 - top, `PROSIT ${year ?? signYear()}!`);

  // Brüstung (Holz, Papierstreifen mit Tintenkanten)
  g.fillStyle = '#3A2338';
  g.fillRect(0, 784, W, BASE_Y - 784);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  for (let x = 24; x < W; x += 64) {
    g.fillStyle = '#5A3446';
    g.fillRect(x, 796, 14, BASE_Y - 804);
    g.strokeRect(x, 796, 14, BASE_Y - 804);
  }
  g.fillStyle = '#7A4A3E';
  g.fillRect(0, 772, W, 16);
  g.beginPath();
  g.moveTo(0, 772);
  g.lineTo(W, 772);
  g.moveTo(0, 788);
  g.lineTo(W, 788);
  g.stroke();
  // Thekenplatte und Front
  g.fillStyle = '#C98B4E';
  g.fillRect(0, BASE_Y - 8, W, 18);
  g.fillStyle = '#7A4A2A';
  g.fillRect(0, BASE_Y + 10, W, H - BASE_Y - 10);
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, BASE_Y - 8);
  g.lineTo(W, BASE_Y - 8);
  g.moveTo(0, BASE_Y + 10);
  g.lineTo(W, BASE_Y + 10);
  g.stroke();
  g.fillStyle = 'rgba(255, 244, 220, 0.35)';
  g.fillRect(0, BASE_Y - 4, W, 3);
  if (season) {
    const cols = [GOLD, '#FF5FA2', '#2ED3E6', PAPER, '#B38CFF'];
    for (let i = 0; i < 60; i++) {
      g.fillStyle = cols[i % cols.length];
      g.save();
      g.translate(r() * W, BASE_Y - 2 + r() * 6);
      g.rotate(r() * 3);
      g.fillRect(-5, -2.5, 10, 5);
      g.restore();
    }
  }
}

function skyline(g, r, base, body, light, density, maxH) {
  let x = -20;
  g.lineWidth = 3;
  g.strokeStyle = INK;
  while (x < W + 20) {
    const w = 70 + r() * 120;
    const h = 50 + r() * maxH;
    g.fillStyle = body;
    g.beginPath();
    g.rect(x, base - h, w, H - base + h);
    g.fill();
    g.stroke();
    if (r() < 0.25) {
      g.beginPath();
      g.rect(x + w * 0.3, base - h - 24, w * 0.4, 24);
      g.fill();
      g.stroke();
    }
    g.fillStyle = light;
    for (let wy = base - h + 16; wy < 770; wy += 26) for (let wx = x + 12; wx < x + w - 14; wx += 22) if (r() < density) g.fillRect(wx, wy, 8, 11);
    x += w + 6 + r() * 26;
  }
}

/** Fernsehturm als ausgeschnittene Silhouette (Wahrzeichen der Szene). */
function tvTower(g, x, base) {
  g.lineWidth = 3.5;
  g.strokeStyle = INK;
  g.fillStyle = '#2B2F6E';
  g.beginPath();
  g.moveTo(x - 10, base);
  g.lineTo(x - 6, 330);
  g.lineTo(x + 6, 330);
  g.lineTo(x + 10, base);
  g.closePath();
  g.fill();
  g.stroke();
  g.beginPath();
  g.ellipse(x, 470, 38, 30, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.fillStyle = '#C9A64A';
  for (let i = -3; i <= 3; i++) g.fillRect(x + i * 9 - 2, 466, 4, 6);
  g.fillStyle = '#2B2F6E';
  g.beginPath();
  g.rect(x - 3, 262, 6, 70);
  g.fill();
  g.stroke();
  g.fillStyle = '#E8473F';
  g.beginPath();
  g.arc(x, 258, 6, 0, TAU);
  ink(g, '#E8473F', 2.5);
}

function bunting(g, r, y0 = 0) {
  const cols = [GOLD, '#FF5FA2', '#2ED3E6', PAPER, '#B38CFF'];
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, y0 + 20);
  g.quadraticCurveTo(960, y0 + 120, 1920, y0 + 20);
  g.stroke();
  const n = 28;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = 1920 * t;
    const py = y0 + 20 + 2 * t * (1 - t) * 100;
    g.beginPath();
    g.moveTo(px - 15, py);
    g.lineTo(px + 15, py);
    g.lineTo(px + (r() - 0.5) * 6, py + 36);
    g.closePath();
    ink(g, cols[i % cols.length], 2.5);
  }
}

/** Saison-Schild: pinke Papiertafel mit Klebestreifen, Schrift in Papier mit Tintenkontur. */
function sign(g, x, y, text) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.025);
  g.font = `800 56px ${FONT}`;
  const tw = g.measureText(text).width;
  const w = tw + 70;
  const h = 84;
  g.fillStyle = SHADOW;
  roundRect(g, -w / 2 + 6, -h / 2 + 8, w, h, 8);
  g.fill();
  roundRect(g, -w / 2, -h / 2, w, h, 8);
  ink(g, '#FF5FA2', 4);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 9;
  g.strokeStyle = INK;
  g.strokeText(text, 0, 3);
  g.fillStyle = PAPER;
  g.fillText(text, 0, 3);
  // Klebestreifen
  g.fillStyle = 'rgba(255, 210, 63, 0.8)';
  for (const sx of [-1, 1]) {
    g.save();
    g.translate(sx * (w / 2 - 12), -h / 2);
    g.rotate(sx * 0.5);
    g.fillRect(-36, -13, 72, 26);
    g.restore();
  }
  g.restore();
}

function lightString(g, pts, season) {
  g.strokeStyle = INK;
  g.lineWidth = 3;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
    for (let k = 0; k < 9; k++) {
      const t = (k + 0.5) / 9;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t + 4;
      const c = season ? [GOLD, '#FF5FA2', '#2ED3E6', '#B38CFF'][k % 4] : k % 2 ? '#FFE3A0' : '#FFC46B';
      g.fillStyle = INK;
      g.fillRect(x - 4, y - 2, 8, 8);
      g.beginPath();
      g.ellipse(x, y + 14, 8, 11, 0, 0, TAU);
      ink(g, c, 3);
    }
  }
}

// ---- Sprites ------------------------------------------------------------------------------------

function balloon(color) {
  return sprite(150, 230, (g) => {
    g.scale(SC, SC);
    g.translate(0, -30);
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(0, 50);
    g.bezierCurveTo(-12, 72, 12, 92, -4, 116);
    g.stroke();
    g.beginPath();
    g.moveTo(0, 44);
    g.bezierCurveTo(-52, 30, -48, -46, 0, -46);
    g.bezierCurveTo(48, -46, 52, 30, 0, 44);
    g.closePath();
    ink(g, color, 4);
    g.beginPath();
    g.moveTo(-7, 52);
    g.lineTo(7, 52);
    g.lineTo(0, 43);
    g.closePath();
    ink(g, color, 3);
    g.fillStyle = 'rgba(255, 244, 220, 0.75)';
    g.beginPath();
    g.ellipse(-17, -20, 7, 14, 0.5, 0, TAU);
    g.fill();
  });
}

function starSprite() {
  return sprite(130, 130, (g) => {
    g.scale(SC, SC);
    starPath(g, 0, 0, 42);
    ink(g, GOLD, 4.5);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(-9, -4, 3.8, 0, TAU);
    g.arc(9, -4, 3.8, 0, TAU);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = INK;
    g.beginPath();
    g.arc(0, 4, 8, 0.3, Math.PI - 0.3);
    g.stroke();
  });
}

function bombSprite() {
  return sprite(130, 140, (g) => {
    g.scale(SC, SC);
    g.translate(0, 10);
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, -40);
    g.quadraticCurveTo(10, -56, 22, -52);
    g.stroke();
    g.strokeStyle = '#C9A36A';
    g.lineWidth = 3.5;
    g.stroke();
    roundRect(g, -10, -42, 20, 13, 3);
    ink(g, '#5A5278', 3);
    g.beginPath();
    g.arc(0, 0, 33, 0, TAU);
    ink(g, '#2B2757', 4);
    g.save();
    g.beginPath();
    g.arc(0, 0, 33, 0, TAU);
    g.clip();
    g.fillStyle = '#E8473F';
    g.fillRect(-40, -10, 80, 20);
    g.restore();
    g.beginPath();
    g.moveTo(-32, -10);
    g.lineTo(32, -10);
    g.moveTo(-32, 10);
    g.lineTo(32, 10);
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = PAPER;
    g.font = `800 14px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BUMM', 0, 1);
    g.fillStyle = 'rgba(255, 244, 220, 0.4)';
    g.beginPath();
    g.ellipse(-13, -18, 7, 4, -0.6, 0, TAU);
    g.fill();
  });
}

function cloverSprite() {
  return sprite(120, 120, (g) => {
    g.scale(SC, SC);
    g.strokeStyle = INK;
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(0, 4);
    g.quadraticCurveTo(8, 26, 2, 40);
    g.stroke();
    g.strokeStyle = '#2E8B62';
    g.lineWidth = 4.5;
    g.stroke();
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate(i * Math.PI / 2 + Math.PI / 4);
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-26, -14, -18, -36, 0, -24);
      g.bezierCurveTo(18, -36, 26, -14, 0, 0);
      g.closePath();
      ink(g, '#3FBF7F', 3.5);
      g.restore();
    }
  });
}

function pigSprite(wingUp) {
  return sprite(190, 150, (g) => {
    g.scale(SC * 0.98, SC * 0.98);
    const pink = '#FF9DB8';
    const dark = '#E06C8E';
    wing(g, -6, -22, wingUp, true);
    for (const lx of [-24, -6, 14, 30]) {
      roundRect(g, lx - 5, 16, 10, 20, 3);
      ink(g, dark, 3);
    }
    g.beginPath();
    g.ellipse(0, 4, 46, 32, 0, 0, TAU);
    ink(g, pink, 4);
    g.beginPath();
    g.arc(40, -6, 24, 0, TAU);
    ink(g, pink, 4);
    g.beginPath();
    g.moveTo(30, -26);
    g.lineTo(36, -44);
    g.lineTo(46, -26);
    g.closePath();
    ink(g, dark, 3);
    g.beginPath();
    g.ellipse(60, -2, 10, 12, 0, 0, TAU);
    ink(g, '#FF7FA3', 3);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(57, -5, 2.4, 0, TAU);
    g.arc(62, 1, 2.4, 0, TAU);
    g.arc(44, -12, 3.8, 0, TAU);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(-52, -2, 7, 0, 5);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(24 + Math.cos(i * Math.PI / 2) * 5, 16 + Math.sin(i * Math.PI / 2) * 5, 4.5, 0, TAU);
      ink(g, '#3FBF7F', 2);
    }
    wing(g, 2, -18, wingUp, false);
  });
}

function wing(g, x, y, up, back) {
  g.save();
  g.translate(x, y);
  g.rotate(up ? -0.7 : 0.15);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-10, -40, -46, -44, -50, -26);
  g.bezierCurveTo(-36, -24, -40, -10, -26, -10);
  g.bezierCurveTo(-24, -2, -10, 2, 0, 0);
  g.closePath();
  ink(g, back ? '#E5D3A8' : PAPER, 3);
  g.restore();
}

function glassSprite() {
  return sprite(100, 100, (g) => {
    g.scale(1.1, 1.1);
    g.translate(0, 4);
    // Schale
    g.beginPath();
    g.moveTo(-30, -22);
    g.quadraticCurveTo(-26, 2, 0, 4);
    g.quadraticCurveTo(26, 2, 30, -22);
    g.closePath();
    ink(g, '#D8ECF5', 3.5);
    g.beginPath();
    g.moveTo(-27, -16);
    g.quadraticCurveTo(-22, 1, 0, 2);
    g.quadraticCurveTo(22, 1, 27, -16);
    g.closePath();
    g.fillStyle = '#FFE58A';
    g.fill();
    g.beginPath();
    g.ellipse(0, -22, 30, 7, 0, 0, TAU);
    ink(g, '#F5FAFF', 3.5);
    g.beginPath();
    g.rect(-2.5, 4, 5, 22);
    ink(g, '#D8ECF5', 2.5);
    g.beginPath();
    g.ellipse(0, 28, 16, 4.5, 0, 0, TAU);
    ink(g, '#D8ECF5', 3);
    g.fillStyle = PAPER;
    for (const [bx, by] of [[-10, -10], [6, -6], [12, -14]]) {
      g.beginPath();
      g.arc(bx, by, 2.2, 0, TAU);
      g.fill();
    }
  });
}

function traySprite() {
  return sprite(250, 40, (g) => {
    g.beginPath();
    g.ellipse(0, 0, 112, 11, 0, 0, TAU);
    ink(g, '#CFD3E6', 3.5);
    g.fillStyle = 'rgba(255, 255, 255, 0.6)';
    g.fillRect(-80, -4, 70, 3);
  });
}

/** Korken (≈ 34 px hoch – ein gutes Stück größer als der Trefferkreis, damit man den Flug sieht). */
export function corkSprite(scale = 1.45) {
  return sprite(60, 60, (g) => {
    g.scale(scale, scale);
    g.beginPath();
    g.ellipse(0, -6, 13, 9, 0, Math.PI, 0);
    g.lineTo(13, -4);
    g.lineTo(8, -4);
    g.lineTo(8, 14);
    g.quadraticCurveTo(0, 17, -8, 14);
    g.lineTo(-8, -4);
    g.lineTo(-13, -4);
    g.closePath();
    ink(g, '#D9A441', 2.6);
    g.fillStyle = 'rgba(90, 50, 20, 0.5)';
    for (const [x, y] of [[-3, 4], [3, 9], [-4, -8], [5, -9], [1, 0]]) g.fillRect(x, y, 2, 2);
    g.strokeStyle = '#CFD3E6';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-8, -1.5);
    g.lineTo(8, -1.5);
    g.stroke();
  }, { sx: 3, sy: 4 });
}

/** Sektflasche in Spielerfarbe (Folie + Etikett mit Namen); Ursprung = Flaschenboden. */
export function bottleSprite(color, name) {
  const w = 128;
  const h = BOTTLE_H + 26;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.translate(w / 2 - 2, h - 8);
  g.lineJoin = 'round';
  const half = 40;
  const neck = 15;
  const path = () => {
    g.beginPath();
    g.moveTo(-half, -8);
    g.quadraticCurveTo(-half, 0, -half + 8, 0);
    g.lineTo(half - 8, 0);
    g.quadraticCurveTo(half, 0, half, -8);
    g.lineTo(half, -126);
    g.bezierCurveTo(half, -170, neck, -164, neck, -196);
    g.lineTo(neck, -BOTTLE_H + 6);
    g.lineTo(-neck, -BOTTLE_H + 6);
    g.lineTo(-neck, -196);
    g.bezierCurveTo(-neck, -164, -half, -170, -half, -126);
    g.closePath();
  };
  // harter Schatten
  g.save();
  g.translate(5, 5);
  path();
  g.fillStyle = SHADOW;
  g.fill();
  g.restore();
  path();
  ink(g, '#1F6B4A', 4);
  // Folie (Spielerfarbe)
  g.beginPath();
  g.moveTo(-neck - 2, -BOTTLE_H + 4);
  g.lineTo(neck + 2, -BOTTLE_H + 4);
  g.lineTo(neck + 3, -176);
  g.quadraticCurveTo(0, -168, -neck - 3, -176);
  g.closePath();
  ink(g, color, 3.5);
  g.strokeStyle = 'rgba(27, 22, 48, 0.3)';
  g.lineWidth = 2;
  for (let y = -BOTTLE_H + 16; y < -182; y += 8) {
    g.beginPath();
    g.moveTo(-neck + 2, y);
    g.lineTo(neck - 2, y + 2);
    g.stroke();
  }
  // Etikett: Papier mit Band in Spielerfarbe, Name groß
  roundRect(g, -half + 4, -114, half * 2 - 8, 74, 6);
  ink(g, PAPER, 3);
  g.save();
  roundRect(g, -half + 4, -114, half * 2 - 8, 74, 6);
  g.clip();
  g.fillStyle = color;
  g.fillRect(-half, -114, half * 2, 15);
  g.fillRect(-half, -52, half * 2, 12);
  g.restore();
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(-half + 4, -99);
  g.lineTo(half - 4, -99);
  g.moveTo(-half + 4, -52);
  g.lineTo(half - 4, -52);
  g.stroke();
  g.fillStyle = INK;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Name groß aufs Etikett; passt er nicht mehr lesbar (unter 20 px), steht dort das Monogramm –
  // der volle Name steht ohnehin auf dem Schild über der Flasche
  const full = String(name ?? '').trim();
  let label = full;
  let fs = 24;
  g.font = `800 ${fs}px ${FONT}`;
  while (g.measureText(label).width > half * 2 - 14 && fs > 20) {
    fs--;
    g.font = `800 ${fs}px ${FONT}`;
  }
  if (g.measureText(label).width > half * 2 - 14) {
    label = [...full][0]?.toUpperCase() ?? '';
    fs = 40;
    g.font = `800 ${fs}px ${FONT}`;
  }
  g.fillText(label, 0, -75);
  // Glanzstreifen (flach)
  g.fillStyle = 'rgba(255, 244, 220, 0.28)';
  g.beginPath();
  g.moveTo(-half + 9, -14);
  g.lineTo(-half + 16, -14);
  g.lineTo(-half + 16, -36);
  g.lineTo(-half + 9, -36);
  g.closePath();
  g.moveTo(-half + 9, -120);
  g.lineTo(-half + 16, -120);
  g.quadraticCurveTo(-24, -160, -10, -180);
  g.lineTo(-13, -182);
  g.quadraticCurveTo(-30, -160, -half + 9, -126);
  g.closePath();
  g.fill();
  return c;
}

/** Mündungsknall: gezackter Papierstern (statt Leuchtblitz). */
function flashSprite() {
  return sprite(150, 150, (g) => {
    starPath(g, 0, 0, 62, 0.55, 9, 0.2);
    ink(g, '#FFF1C2', 4);
    starPath(g, 0, 0, 34, 0.55, 7, 0.5);
    ink(g, GOLD, 3);
  }, { sx: 0, sy: 0 });
}

/** Böller: großer gezackter Knallstern. */
function boomSprite() {
  return sprite(300, 300, (g) => {
    starPath(g, 0, 0, 132, 0.6, 12, 0.1);
    ink(g, '#FF9D3D', 5);
    starPath(g, 0, 0, 86, 0.6, 10, 0.4);
    ink(g, GOLD, 4);
    g.font = `800 52px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = INK;
    g.strokeText('BUMM!', 0, 4);
    g.fillStyle = PAPER;
    g.fillText('BUMM!', 0, 4);
  });
}

/** Glücks-Kleeblatt-Zustand an der Flasche: gestrichelter grüner Papierring. */
function luckySprite() {
  return sprite(240, 240, (g) => {
    g.beginPath();
    g.arc(0, 0, 104, 0, TAU);
    g.fillStyle = 'rgba(63, 191, 127, 0.22)';
    g.fill();
    g.setLineDash([18, 12]);
    g.lineWidth = 7;
    g.strokeStyle = '#3FBF7F';
    g.stroke();
  }, { sx: 0, sy: 0 });
}

/** Rauchwölkchen als Papierkreis mit Tintenrand (Radius 40, ohne Schatten) – einmal gemalt, pro Bild nur skaliert. */
function smokeSprite() {
  return sprite(88, 88, (g) => {
    g.beginPath();
    g.arc(0, 0, 40, 0, TAU);
    g.fillStyle = '#8C84B8';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = INK;
    g.stroke();
  }, { sx: 0, sy: 0 });
}

let SPR = null;
export function sprites() {
  if (SPR) return SPR;
  SPR = {
    balloons: BALLOON_COLORS.map(balloon),
    gold: balloon(GOLD),
    star: starSprite(),
    bomb: bombSprite(),
    clover: cloverSprite(),
    pig: [pigSprite(false), pigSprite(true)],
    glass: glassSprite(),
    tray: traySprite(),
    cork: corkSprite(),
    corkSmall: corkSprite(1),
    lucky: luckySprite(),
    flash: flashSprite(),
    boom: boomSprite(),
    smoke: smokeSprite(),
  };
  return SPR;
}

function blit(g, img, x, y, rot = 0, s = 1) {
  if (!rot && s === 1) return g.drawImage(img, x - img.width / 2, y - img.height / 2);
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(s, s);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  g.restore();
}

export function drawTarget(g, t, time) {
  const S = sprites();
  const wob = Math.sin(time * 2 + (t.ph ?? 0)) * 0.12;
  const pop = Math.min(1, t.age * 5); // kurzes Aufploppen beim Erscheinen
  const s = 0.6 + 0.4 * pop;
  switch (t.kind) {
    case 'balloon': return blit(g, S.balloons[t.color % S.balloons.length], t.x, t.y + 30 * SC * s, wob, s);
    case 'goldBalloon': return blit(g, S.gold, t.x, t.y + 30 * SC * s, wob, s);
    case 'star': return blit(g, S.star, t.x, t.y, t.rot, s * (1 + Math.sin(time * 8 + t.ph) * 0.06));
    case 'clover': return blit(g, S.clover, t.x, t.y, Math.sin(t.rot) * 0.5, s);
    case 'pig': {
      const img = S.pig[Math.floor(time * 8 + t.ph) % 2];
      g.save();
      g.translate(t.x, t.y);
      if (t.vx < 0) g.scale(-1, 1);
      g.rotate(Math.cos(t.age * t.freq + t.ph) * 0.18);
      g.scale(s, s);
      g.drawImage(img, -img.width / 2, -img.height / 2);
      g.restore();
      return;
    }
    case 'bomb': {
      blit(g, S.bomb, t.x, t.y - 10 * SC * s, t.rot * 0.3 + wob * 0.5, s);
      // Funken an der Lunte (kleine Papierschnipsel)
      const fx = t.x + 22 * SC * s;
      const fy = t.y - 62 * SC * s;
      for (let i = 0; i < 4; i++) {
        const a = time * 20 + i * 1.7;
        g.fillStyle = i % 2 ? GOLD : '#FF7A3D';
        g.fillRect(fx + Math.cos(a) * 8 - 3, fy + Math.sin(a * 1.3) * 8 - 3, 6, 6);
      }
      return;
    }
    case 'glass': return blit(g, S.glass, t.x, t.y);
    default:
  }
}

export function drawTray(g, tr) {
  blit(g, sprites().tray, tr.x, tr.y);
}

/**
 * Korken mit Flugspur in Spielerfarbe (durchgehender Schweif, nach hinten dünner und blasser).
 * @param {string} [color] Farbe des Schützen
 */
export function drawCork(g, c, color = PAPER) {
  const S = sprites();
  const tr = c.trail;
  if (tr.length > 1) {
    // Drei Bänder statt Einzelsegmente: je ein Pfad für Tusche und Farbe (6 statt ~2·n Striche pro Korken)
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const n = tr.length;
    const B = Math.min(3, n - 1);
    for (let b = 0; b < B; b++) {
      const i0 = Math.floor((b * (n - 1)) / B);
      const i1 = Math.floor(((b + 1) * (n - 1)) / B);
      const k = (b + 1) / B;
      g.beginPath();
      g.moveTo(tr[i0][0], tr[i0][1]);
      for (let i = i0 + 1; i <= i1; i++) g.lineTo(tr[i][0], tr[i][1]);
      g.globalAlpha = 0.25 + 0.75 * k;
      g.strokeStyle = INK;
      g.lineWidth = 6 + 10 * k;
      g.stroke();
      g.strokeStyle = color;
      g.lineWidth = 2 + 8 * k;
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  blit(g, S.cork, c.x, c.y, c.rot);
}

/**
 * Flasche zeichnen: geneigt in Zielrichtung, Rückstoß, Ladehemmung, Korken steckt (bereit) oder kommt hoch.
 * @param {{x:number,angle:number,recoil:number,reload:number,jam:number,lucky:number,aim:any,away:boolean}} b
 */
// Zielpunkte als vorgerenderte Sprites (Farbe + Tuschering), eins pro Spielerfarbe
const aimDots = new Map();
function aimDot(color) {
  let c = aimDots.get(color);
  if (!c) {
    c = canvas(20, 20);
    const g = c.getContext('2d');
    g.beginPath();
    g.arc(10, 10, 8, 0, TAU);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = INK;
    g.stroke();
    aimDots.set(color, c);
  }
  return c;
}

export function drawBottle(g, b, img, color, time, { reloadMax = 0.8, preview = true } = {}) {
  const S = sprites();
  const tilt = tiltOf(b.angle);
  const shake = b.jam > 0 ? Math.sin(time * 60) * 3 : 0;
  if (b.lucky > 0) {
    g.globalAlpha = Math.min(1, b.lucky);
    blit(g, S.lucky, b.x, BASE_Y - 130, time * 0.6);
    g.globalAlpha = 1;
  }
  if (b.aim && preview) {
    const pts = trajectory(b.x, b.aim.angle, b.aim.power, 0.55, 0.045);
    const dot = aimDot(color);
    pts.forEach((p, i) => {
      g.globalAlpha = 0.95 - (i / pts.length) * 0.7;
      const r = (8 - i * 0.35) / 8;
      g.drawImage(dot, p.x - 10 * r, p.y - 10 * r, 20 * r, 20 * r);
    });
    g.globalAlpha = 1;
  }
  g.save();
  g.translate(b.x + shake, BASE_Y);
  g.rotate(tilt);
  const back = b.recoil * 16;
  g.translate(0, back * 0.6);
  g.scale(1 + b.recoil * 0.06, 1 - b.recoil * 0.08);
  g.globalAlpha = b.away ? 0.45 : 1;
  g.drawImage(img, -img.width / 2 + 2, -img.height + 8);
  // Korken in der Mündung: kommt beim Nachladen hoch
  const ready = b.jam <= 0 ? 1 - Math.min(1, b.reload / reloadMax) : 0;
  if (ready > 0) {
    // nur der Teil über der Mündung (Quellausschnitt statt clip – billiger)
    const ck = S.corkSmall;
    const y0 = -BOTTLE_H - 22 + (1 - ready) * 30;
    const vh = Math.min(ck.height, -BOTTLE_H + 6 - y0);
    if (vh > 0) g.drawImage(ck, 0, 0, ck.width, vh, -ck.width / 2, y0, ck.width, vh);
  }
  g.globalAlpha = 1;
  g.restore();
  if (b.recoil > 0.5) {
    const m = muzzle(b.x, b.angle);
    const a = (b.recoil - 0.5) * 2;
    g.globalAlpha = a;
    blit(g, S.flash, m.x, m.y, time * 3, 0.6 + 0.5 * (1 - a));
    g.globalAlpha = 1;
  }
}

// ---- Effekte ------------------------------------------------------------------------------------

/**
 * Treffer-Effekte: Ring, Papierschnipsel (gemeinsames Limit), Knallstern, Schaum, Rauch und Treffer-Zahlen
 * (vorgerenderte Text-Sprites). eco = Sparmodus: keine Schnipsel/Ringe/Wackler – nur die Zahlen.
 */
export class Fx {
  constructor() {
    this.list = [];
    this.bits = new Bits();
    this.shake = 0;
    this.t = 0;
    this.eco = false;
    this.texts = new Map();
    /** Flächen, die Einblendungen nicht verdecken dürfen ({x, y, w, h}, Mitte) – vom Spiel je Bild gesetzt. */
    this.blocked = [];
  }

  textSprite(text, color, size, plate = null) {
    const key = `${text}|${color}|${size}|${plate ?? ''}`;
    let s = this.texts.get(key);
    if (!s) {
      if (this.texts.size > 60) this.texts.clear();
      s = makePopText(text, color, size, 1, { plate });
      this.texts.set(key, s);
    }
    return s;
  }

  /**
   * Schwebende Zahl/Text (steigt POP_RISE px, knallt kurz auf). Bleibt auf dem ganzen Weg im Bild (nach
   * Breite geklemmt, oben samt Anstieg) und landet nicht auf einer noch lesbaren Einblendung oder einem
   * Schild: erst nach oben ausweichen, reicht der Platz nicht, nach unten.
   */
  popup(x, y, text, color, size = 46) {
    const spr = this.textSprite(text, color, size);
    // Aufknall-Skalierung bis 1,2 – so viel Rand bleibt frei
    const half = (spr.w * 1.2) / 2 + 12;
    x = Math.max(half, Math.min(W - half, x));
    const top = 16 - SCENE_TOP + POP_RISE + (spr.h * 1.2) / 2; // höchster Start, der oben nicht anstößt
    const bottom = H - 110;
    y = Math.max(Math.max(150, top), Math.min(bottom, y));
    // Einblendungen steigen alle gleich schnell – Vergleich an der jetzigen Stelle reicht. Schilder über
    // den Flaschen („Ladehemmung!“, Namen) stehen still – dort zählt der ganze Weg nach oben.
    const busy = [
      ...this.list.filter((p) => p.k === 'text' && p.life > p.max * 0.3).map((p) => ({ x: p.x, y: p.y, w: p.spr.w, h: p.spr.h, still: false })),
      ...this.blocked.map((b) => ({ ...b, still: true })),
    ];
    const hit = (yy) =>
      busy.find((b) => {
        if (Math.abs(b.x - x) >= (b.w + spr.w) / 2) return false;
        const lo = yy - spr.h / 2 - (b.still ? POP_RISE : 0);
        return lo < b.y + b.h / 2 - 6 && yy + spr.h / 2 > b.y - b.h / 2 + 6;
      });
    const search = (dir) => {
      let yy = y;
      for (let i = 0; i < 8; i++) {
        const o = hit(yy);
        if (!o) return yy;
        yy = dir < 0 ? o.y - (o.h + spr.h) / 2 + 4 : o.y + (o.h + spr.h) / 2 - 4 + (o.still ? POP_RISE : 0);
        if (yy < top || yy > bottom) return null;
      }
      return hit(yy) ? null : yy;
    };
    y = search(-1) ?? search(1) ?? y;
    this.list.push({ k: 'text', x, y, spr, life: POP_LIFE, max: POP_LIFE });
  }

  ring(x, y, color = PAPER, r1 = 110, life = 0.3) {
    if (this.eco) return;
    this.list.push({ k: 'ring', x, y, life, max: life, c: color, r0: 16, r1 });
  }

  burst(x, y, colors, n = 14, opts) {
    if (this.eco) return;
    this.bits.burst(x, y, colors, this.t, n, opts);
  }

  /** Ballon platzt: Ring + Gummifetzen */
  pop(x, y, color) {
    this.ring(x, y, PAPER, 100, 0.22);
    this.burst(x, y, [color, color, PAPER], 14, { spread: 6.2, speed: 0.8 });
  }

  confetti(x, y, n = 26) {
    this.burst(x, y, [GOLD, '#FF5FA2', '#2ED3E6', '#3FBF7F', PAPER], n, { spread: 3.2, speed: 1.1 });
  }

  sparkle(x, y, color = GOLD, n = 16) {
    this.ring(x, y, color, 120, 0.35);
    this.burst(x, y, [color, PAPER], n, { spread: 6.2, speed: 0.9 });
  }

  shards(x, y) {
    this.burst(x, y, ['#D8ECF5', '#FFE58A', PAPER], 14, { spread: 3, speed: 0.9 });
  }

  boom(x, y) {
    if (!this.eco) this.shake = Math.max(this.shake, 0.45);
    this.list.push({ k: 'boom', x, y, life: 0.55, max: 0.55 });
    this.burst(x, y, ['#FF9D3D', GOLD, '#E8473F', PAPER], 24, { spread: 6.2, speed: 1.3 });
    if (!this.eco) for (let i = 0; i < 4; i++) this.list.push({ k: 'smoke', x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 40, life: 1.2, max: 1.2, r: 26 + Math.random() * 16 });
  }

  /** Sektschaum aus der Mündung */
  foam(x, y, angle, color) {
    if (this.eco) return;
    for (let i = 0; i < 10; i++) {
      const a = angle + (Math.random() - 0.5) * 0.7;
      const v = 140 + Math.random() * 380;
      this.list.push({ k: 'foam', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.3, max: 0.8, c: i % 4 ? '#FFF6DC' : color });
    }
  }

  puff(x, y) {
    if (this.eco) return;
    for (let i = 0; i < 3; i++) this.list.push({ k: 'smoke', x, y, vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 40, life: 0.9, max: 0.9, r: 14 + Math.random() * 10 });
  }

  draw(g, dt) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt);
    const S = sprites();
    const keep = [];
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const a = p.life / p.max;
      if (p.k === 'text') {
        const age = p.max - p.life;
        p.y -= (POP_RISE / POP_LIFE) * dt;
        const sc = age < 0.12 ? 0.6 + (age / 0.12) * 0.6 : age < 0.22 ? 1.2 - (age - 0.12) * 2 : 1;
        g.globalAlpha = Math.min(1, a * 2.5);
        const { c, w, h } = p.spr;
        g.drawImage(c, p.x - (w * sc) / 2, p.y - (h * sc) / 2, w * sc, h * sc);
      } else if (p.k === 'foam') {
        p.vy += 700 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = a;
        g.fillStyle = p.c;
        g.beginPath();
        g.arc(p.x, p.y, 8 * a + 3, 0, TAU);
        g.fill();
      } else if (p.k === 'ring') {
        const r = p.r0 + (1 - a) * (p.r1 - p.r0);
        g.globalAlpha = Math.min(1, a * 1.6);
        g.lineWidth = 12 * a + 3;
        g.strokeStyle = INK;
        g.beginPath();
        g.arc(p.x, p.y, r, 0, TAU);
        g.stroke();
        g.lineWidth = 8 * a + 1;
        g.strokeStyle = p.c;
        g.stroke();
      } else if (p.k === 'boom') {
        const age = p.max - p.life;
        g.globalAlpha = Math.min(1, a * 2);
        blit(g, S.boom, p.x, p.y, age * 0.6, 0.5 + Math.min(1, age / 0.12) * 0.55);
      } else if (p.k === 'smoke') {
        // Rauch als Papierwölkchen (flach, Tintenrand) – kein weicher Schleier
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = Math.min(1, a * 2);
        blit(g, sprites().smoke, p.x, p.y, 0, (p.r * (1.3 - a * 0.4)) / 40);
      }
    }
    g.globalAlpha = 1;
    this.list = keep;
    this.bits.draw(g, this.t);
  }
}

/** Feuerwerk am Stadthimmel (nur Silvester-Modus), sparsam, hinter allen Zielen; teilt sich das Budget mit den Schnipseln. */
export class SkyFireworks {
  constructor() {
    this.parts = [];
    this.next = 0.6;
  }

  draw(g, dt, busy = 0) {
    this.next -= dt;
    if (this.next <= 0) {
      this.next = 1.4 + Math.random() * 2.4;
      // Wenn gerade viele Treffer-Schnipsel fliegen, diesmal aussetzen (gemeinsames Partikel-Budget)
      if (busy < 30) {
        const x = 120 + Math.random() * (W - 240);
        const y = 110 + Math.random() * 200;
        const c = [GOLD, '#FF5FA2', '#2ED3E6', '#3FBF7F', '#B38CFF'][Math.floor(Math.random() * 5)];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU;
          const v = 90 + (i % 3) * 30;
          this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.5, c });
        }
      }
    }
    const keep = [];
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      p.vy += 50 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.globalAlpha = Math.min(1, p.life) * 0.7;
      g.fillStyle = p.c;
      g.fillRect(p.x - 3, p.y - 3, 6, 6);
    }
    g.globalAlpha = 1;
    this.parts = keep;
  }
}

/** Sprites neu erzeugen (z. B. nachdem die Display-Schrift geladen ist). */
export function resetSprites() {
  SPR = null;
}
