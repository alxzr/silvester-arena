// Haubenalarm – Grafik. Statischer Hintergrund (Wohnzimmer bei Nacht, Holzstangen) wird einmal gemalt,
// Futter-Sprites einmal vorgerendert; pro Frame nur Vögel, Futter und ein paar Partikel.
import { W, H, GROUND, PERCHES } from './logic.js';

export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---- Hintergrund --------------------------------------------------------------------------------

export function paintRoom(g, { season = false } = {}) {
  const r = seeded(4242);
  // Tapete
  const wall = g.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#2c2348');
  wall.addColorStop(1, '#1b1632');
  g.fillStyle = wall;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.07;
  g.fillStyle = '#ffffff';
  for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 22, H);
  g.globalAlpha = 0.09;
  for (let y = 30; y < GROUND; y += 64) for (let x = (y / 64) % 2 ? 43 : 11; x < W; x += 64) {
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
  const sky = g.createLinearGradient(0, fy, 0, fy + fh);
  sky.addColorStop(0, '#081033');
  sky.addColorStop(1, '#223a7c');
  g.fillStyle = sky;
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
    const cg = g.createLinearGradient(cx - 70, 0, cx + 70, 0);
    cg.addColorStop(0, '#6d1f3a');
    cg.addColorStop(0.5, '#a3345a');
    cg.addColorStop(1, '#5c1830');
    g.fillStyle = cg;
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
  const lamp = g.createRadialGradient(260, 0, 20, 260, 0, 700);
  lamp.addColorStop(0, 'rgba(255, 200, 120, 0.22)');
  lamp.addColorStop(1, 'rgba(255, 200, 120, 0)');
  g.fillStyle = lamp;
  g.fillRect(0, 0, W, H);
  // Käfigboden (Sand mit Hülsen)
  const floorY = GROUND + 18;
  const fl = g.createLinearGradient(0, floorY, 0, H);
  fl.addColorStop(0, '#d9b77a');
  fl.addColorStop(1, '#a8834a');
  g.fillStyle = fl;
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

function frame(g, x, y, w, h, paint) {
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

function clock(g, x, y) {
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

function rope(g, x, y1, y2) {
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

function perch(g, x1, x2, y, r, th = 22) {
  // Schatten
  g.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(g, x1 + 6, y + 10, x2 - x1, th, th / 2);
  g.fill();
  const wood = g.createLinearGradient(0, y - 2, 0, y + th);
  wood.addColorStop(0, '#c18a52');
  wood.addColorStop(0.45, '#8f5a30');
  wood.addColorStop(1, '#5e381b');
  g.fillStyle = wood;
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
  g.fillStyle = 'rgba(255,230,190,0.35)';
  roundRect(g, x1 + 8, y, x2 - x1 - 16, 4, 2);
  g.fill();
}

function bell(g, x, y) {
  g.strokeStyle = '#b59a6a';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x, y - 14);
  g.lineTo(x, y + 6);
  g.stroke();
  const gr = g.createLinearGradient(x - 18, 0, x + 18, 0);
  gr.addColorStop(0, '#b7861b');
  gr.addColorStop(0.4, '#ffe08a');
  gr.addColorStop(1, '#a3730f');
  g.fillStyle = gr;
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

function bowl(g, x, y) {
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath();
  g.ellipse(x + 4, y + 30, 70, 14, 0, 0, Math.PI * 2);
  g.fill();
  const b = g.createLinearGradient(0, y - 10, 0, y + 30);
  b.addColorStop(0, '#5fb6e8');
  b.addColorStop(1, '#2a6f9e');
  g.fillStyle = b;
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

const GREY = '#9aa1ab';
const GREY_D = '#6b717b';
const YELLOW = '#f6d64a';
const CHEEK = '#f2892a';

/**
 * Nymphensittich, Füße bei (b.x, b.y). Haube: flach (betäubt) … steil (aufgeregt/glücklich).
 * @param {object} b Vogelzustand (x, y, facing, vx, vy, ground, stun, happy, eat, walk, flap)
 * @param {string} color Spielerfarbe (Halstuch)
 */
export function drawBird(g, b, color, t, { scale = 1, hat = false, variant = 0, glow = false } = {}) {
  const [light, dark, wing] = [
    ['#b4bac2',GREY_D,'#5f6670'], ['#fff8df','#dfba5a','#ffe983'],
    ['#adb6c9','#3b4158','#525a6c'], ['#ffecac','#817663','#817976'],
  ][variant % 4];
  const white = variant === 2;
  const stunned = b.stun > 0;
  const air = !b.ground;
  const bob = !air && Math.abs(b.vx) > 20 ? Math.abs(Math.sin(b.walk * 3.2)) * 5 : Math.sin(t * 2.4 + b.x * 0.01) * 1.2;
  const crest = stunned ? 0 : Math.min(1, 0.35 + b.happy * 0.9 + (air ? 0.35 : 0));
  g.save();
  g.translate(b.x, b.y);
  g.scale(b.facing * scale, scale);
  if (glow) {
    g.fillStyle = 'rgba(255, 220, 120, 0.18)';
    g.beginPath();
    g.arc(0, -60, 92, 0, Math.PI * 2);
    g.fill();
  }
  // Schatten nur am Boden
  if (!air) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(-6, 4, 34, 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.translate(0, -bob);
  const lean = air ? -0.12 : Math.max(-0.2, Math.min(0.2, (b.vx * b.facing) / 3000));
  g.rotate(lean);

  // Füße
  g.strokeStyle = '#b98f86';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  if (air) {
    g.moveTo(-6, -14); g.lineTo(-10, -2);
    g.moveTo(6, -14); g.lineTo(4, -2);
  } else {
    g.moveTo(-8, -14); g.lineTo(-8, 0); g.lineTo(-16, 1);
    g.moveTo(6, -14); g.lineTo(6, 0); g.lineTo(-2, 1);
  }
  g.stroke();

  // Schwanz
  g.save();
  g.translate(-16,-35);
  g.rotate(Math.sin(t*5-.7)*.07 + (air ? Math.sin(t*12)*.15 : 0));
  g.translate(16,35);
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

  g.restore();
  // Körper
  const body = g.createLinearGradient(-30, -90, 26, -10);
  body.addColorStop(0, light);
  body.addColorStop(1, dark);
  g.fillStyle = body;
  g.beginPath();
  g.ellipse(-4, -48, 27, 40, 0.28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.ellipse(6, -42, 14, 26, 0.28, 0, Math.PI * 2);
  g.fill();

  // Flügel (flattert in der Luft)
  const flapA = air ? (b.flap > 0 || b.vy > 0 ? Math.sin(t * 38) * 0.8 - 0.6 : -0.25) : stunned ? 0.25 : 0;
  g.save();
  g.translate(-6, -72);
  g.rotate(flapA);
  g.fillStyle = wing;
  g.beginPath();
  g.ellipse(-8, 24, 15, 33, 0.38, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f4f4f2';
  g.beginPath();
  g.ellipse(-3, 22, 6, 17, 0.38, 0, Math.PI * 2);
  if (variant === 3) g.ellipse(-14,15,7,13,.4,0,Math.PI*2);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(-16 + i * 4, 34 + i * 4);
    g.lineTo(-24 + i * 4, 52 + i * 2);
    g.stroke();
  }
  g.restore();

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
  // Haube (3 Federn)
  const base = -2.75 + crest * 1.05; // flach nach hinten … steil nach oben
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

  // Kopf
  const head = g.createRadialGradient(14, -98, 4, 6, -92, 26);
  head.addColorStop(0, white ? '#fff' : '#fff2a0');
  head.addColorStop(0.6, white ? '#eef2fa' : YELLOW);
  head.addColorStop(1, white ? '#a4afbd' : '#d6b23a');
  g.fillStyle = head;
  g.beginPath();
  g.arc(6, -92, 23, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = wing;
  g.beginPath();
  g.arc(6, -92, 23, Math.PI * 0.62, Math.PI * 1.25);
  g.quadraticCurveTo(-4, -92, -6, -73);
  g.fill();
  // Wangenfleck
  const ck = g.createRadialGradient(15, -84, 1, 15, -84, 10);
  ck.addColorStop(0, CHEEK);
  ck.addColorStop(0.7, CHEEK);
  ck.addColorStop(1, 'rgba(242,137,42,0)');
  g.fillStyle = white ? '#dfe5f1' : ck;
  g.beginPath();
  g.arc(15, -84, 10, 0, Math.PI * 2);
  g.fill();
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
  const open = b.eat > 0 ? 4 + Math.sin(t*48)*3 : b.whistle ? 4 + Math.sin(t * 30) * 2 : 0;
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

  if (hat) {
    g.save();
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
    g.restore();
  }
  g.restore();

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
    const body = g.createLinearGradient(-16, 0, 16, 0);
    body.addColorStop(0, '#8e1020');
    body.addColorStop(0.45, '#ff4a4a');
    body.addColorStop(1, '#7a0b18');
    g.fillStyle = body;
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
  SPRITES = {
    seed,
    millet: spray('#e8cf8a', '#c9a75a', 'rgba(255,255,255,0.5)'),
    gold: spray('#ffd34d', '#e0a800', 'rgba(255,255,255,0.9)'),
    bomb,
  };
  return SPRITES;
}

export function drawItem(g, it, t) {
  const sp = itemSprites()[it.kind];
  const fading = it.kind !== 'bomb' && it.landed && it.life < 1.2;
  if (fading && Math.floor(t * 10) % 2) return;
  g.save();
  g.translate(it.x, it.y);
  if (it.landed) {
    g.translate(0, it.kind === 'seed' ? -6 : it.kind === 'bomb' ? -20 : -14);
    g.rotate(it.kind === 'bomb' ? 0 : Math.PI / 2 * (it.id % 2 ? 1 : -1));
  } else g.rotate(it.kind === 'bomb' ? Math.sin(it.rot) * 0.3 : it.rot);
  if (it.kind === 'gold') {
    g.fillStyle = 'rgba(255, 220, 90, 0.28)';
    g.beginPath();
    g.arc(0, 0, 46 + Math.sin(t * 6) * 6, 0, Math.PI * 2);
    g.fill();
  }
  const s = it.kind === 'millet' || it.kind === 'gold' ? 0.62 : 0.72;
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

/** Kleine Partikel: Federn, Funken, Punkte-Popups, Druckwellen. */
export class Fx {
  constructor() {
    this.list = [];
  }

  popup(x, y, text, color) {
    this.list.push({ k: 'text', x, y, text, color, life: 1.1, max: 1.1 });
  }

  feathers(x, y, n = 6) {
    for (let i = 0; i < n; i++) {
      this.list.push({ k: 'feather', x, y, vx: (Math.random() - 0.5) * 260, vy: -120 - Math.random() * 200, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 6, life: 1.6, max: 1.6, c: Math.random() < 0.3 ? '#f6d64a' : '#b7bdc6' });
    }
  }

  boom(x, y) {
    this.list.push({ k: 'ring', x, y, life: 0.5, max: 0.5 });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 250 + Math.random() * 520;
      this.list.push({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, life: 0.7, max: 0.7, c: ['#ffd34d', '#ff8a3d', '#ff4a4a', '#fff'][i % 4] });
    }
  }

  sparkle(x, y, color = '#ffd34d') {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.list.push({ k: 'spark', x, y, vx: Math.cos(a) * 220, vy: Math.sin(a) * 220 - 80, life: 0.5, max: 0.5, c: color });
    }
  }

  draw(g, dt) {
    const keep = [];
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const a = p.life / p.max;
      if (p.k === 'text') {
        p.y -= 70 * dt;
        g.globalAlpha = Math.min(1, a * 2);
        g.font = '900 40px "Segoe UI", Roboto, sans-serif';
        g.textAlign = 'center';
        g.lineWidth = 6;
        g.strokeStyle = 'rgba(0,0,0,0.6)';
        g.strokeText(p.text, p.x, p.y);
        g.fillStyle = p.color;
        g.fillText(p.text, p.x, p.y);
      } else if (p.k === 'feather') {
        p.vy = Math.min(p.vy + 260 * dt, 90);
        p.vx *= 1 - 1.5 * dt;
        p.x += p.vx * dt + Math.sin(p.life * 6) * 0.8;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        g.globalAlpha = Math.min(1, a * 2);
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.c;
        g.beginPath();
        g.ellipse(0, 0, 4, 12, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (p.k === 'spark') {
        p.vy += 900 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = a;
        g.fillStyle = p.c;
        g.fillRect(p.x - 3, p.y - 3, 6, 6);
      } else if (p.k === 'ring') {
        const r = 30 + (1 - a) * 180;
        g.globalAlpha = a;
        g.strokeStyle = '#fff3c4';
        g.lineWidth = 10 * a + 2;
        g.beginPath();
        g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = `rgba(255, 190, 90, ${0.35 * a})`;
        g.fill();
      }
    }
    g.globalAlpha = 1;
    this.list = keep;
  }
}

/** Mini-Feuerwerk im Fenster (Silvester-Modus), sehr sparsam. */
export class WindowFireworks {
  constructor() {
    this.parts = [];
    this.next = 1;
  }

  draw(g, dt) {
    this.next -= dt;
    if (this.next <= 0) {
      this.next = 1.2 + Math.random() * 2.2;
      const x = 800 + Math.random() * 320;
      const y = 100 + Math.random() * 90;
      const c = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(Math.random() * 5)];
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
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      p.vy += 40 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.globalAlpha = Math.min(1, p.life);
      g.fillStyle = p.c;
      g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    g.restore();
    g.globalAlpha = 1;
    this.parts = keep;
  }
}

export const NOTE_COLORS = ['#ff5f6d', '#ffd34d', '#5fd88a', '#5fb6ff'];
export const NOTE_ICONS = ['♪', '♫', '♩', '♬'];
