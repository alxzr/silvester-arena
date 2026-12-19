// Haubenalarm – Kulissen der Arenen. Je Arena eine statische Ebene (einmal gemalt) und eine schlanke
// Effekt-Ebene pro Frame (Schaukel, Wäscheleine, Wassertropfen, Staubsauger, Silvester-Feuerwerk).
import { W, H, GROUND, ARENAS, VAC_WARN } from './logic.js';
import { paintRoom, seeded, roundRect, perch, clock } from './render.js';

const FLOOR_Y = GROUND + 18;

// Verläufe der Effekt-Ebene nur einmal je Zeichenfläche anlegen (nicht in jedem Bild neu)
const gradients = new WeakMap();
function cachedGradient(g, key, make) {
  let m = gradients.get(g);
  if (!m) gradients.set(g, (m = new Map()));
  let gr = m.get(key);
  if (!gr) m.set(key, (gr = make()));
  return gr;
}

/** Statischer Hintergrund der Arena. */
export function paintArena(g, arenaId, { season = false } = {}) {
  if (arenaId === 'kitchen') return paintKitchen(g, season);
  if (arenaId === 'balcony') return paintBalcony(g, season);
  if (arenaId === 'aviary') return paintAviary(g, season);
  return paintRoom(g, { season });
}

// ---- gemeinsame Bausteine ----------------------------------------------------------------------

function garland(g) {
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

function glowAt(g, x, y, r, rgb, a) {
  const gr = g.createRadialGradient(x, y, 10, x, y, r);
  gr.addColorStop(0, `rgba(${rgb}, ${a})`);
  gr.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

function nightSky(g, x, y, w, h, r, stars = 40) {
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#081033');
  sky.addColorStop(1, '#223a7c');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < stars; i++) {
    g.globalAlpha = 0.3 + r() * 0.7;
    g.fillRect(x + r() * w, y + r() * h * 0.7, 2, 2);
  }
  g.globalAlpha = 1;
}

function skyline(g, x0, x1, base, r, { min = 50, max = 160, color = '#0a0f24', lit = 0.28 } = {}) {
  let x = x0;
  while (x < x1) {
    const w = 34 + r() * 60;
    const h = min + r() * (max - min);
    g.fillStyle = color;
    g.fillRect(x, base - h, w + 1, h);
    g.fillStyle = '#ffd77a';
    for (let wy = base - h + 12; wy < base - 10; wy += 18) for (let wx = x + 7; wx < x + w - 9; wx += 13) if (r() < lit) g.fillRect(wx, wy, 6, 8);
    x += w;
  }
}

function shelfBoard(g, x1, x2, y, { color = '#a8733f', dark = '#6e4524', brackets = true } = {}) {
  if (brackets) {
    g.fillStyle = '#3d3448';
    for (const bx of [x1 + 40, x2 - 52]) {
      g.beginPath();
      g.moveTo(bx, y + 14);
      g.lineTo(bx + 12, y + 14);
      g.lineTo(bx + 12, y + 70);
      g.closePath();
      g.fill();
    }
  }
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(x1 + 6, y + 12, x2 - x1, 10);
  const wood = g.createLinearGradient(0, y - 4, 0, y + 16);
  wood.addColorStop(0, color);
  wood.addColorStop(1, dark);
  g.fillStyle = wood;
  roundRect(g, x1, y - 4, x2 - x1, 18, 4);
  g.fill();
  g.fillStyle = 'rgba(255,240,210,0.35)';
  g.fillRect(x1 + 6, y - 3, x2 - x1 - 12, 3);
}

function jar(g, x, y, w, h, fill, lid = '#c94a4a') {
  g.fillStyle = 'rgba(200,230,255,0.25)';
  roundRect(g, x, y - h, w, h, 6);
  g.fill();
  g.fillStyle = fill;
  roundRect(g, x + 3, y - h * 0.68, w - 6, h * 0.68 - 2, 4);
  g.fill();
  g.fillStyle = lid;
  roundRect(g, x - 2, y - h - 8, w + 4, 10, 3);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(x + 5, y - h + 6, 4, h - 14);
}

function pot(g, x, y, w, h, color, leaves = '#4f9a4a') {
  g.fillStyle = leaves;
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.ellipse(x + w / 2 + i * w * 0.16, y - h - 12 + Math.abs(i) * 5, 7, 18, i * 0.35, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - h);
  g.lineTo(x + w, y - h);
  g.lineTo(x + w * 0.86, y);
  g.lineTo(x + w * 0.14, y);
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x, y - h, w, 6);
}

// ---- Küche -------------------------------------------------------------------------------------

function paintKitchen(g, season) {
  const r = seeded(9031);
  const [table, bowl, counter, shelfL, shelfM, shelfR] = ARENAS.kitchen.perches;
  // Wand: dunkles Petrol mit feinen Kacheln
  const wall = g.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#1d3442');
  wall.addColorStop(1, '#13222d');
  g.fillStyle = wall;
  g.fillRect(0, 0, W, H);
  // Fliesenspiegel hinter der Arbeitsplatte
  g.fillStyle = '#25485a';
  g.fillRect(1210, 380, 640, counter.y - 380);
  g.strokeStyle = 'rgba(255,255,255,0.09)';
  g.lineWidth = 2;
  for (let y = 380; y < counter.y; y += 34) {
    g.beginPath();
    g.moveTo(1210, y);
    g.lineTo(1850, y);
    g.stroke();
    for (let x = 1210 + ((y / 34) % 2 ? 0 : 34); x < 1850; x += 68) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, Math.min(counter.y, y + 34));
      g.stroke();
    }
  }
  if (season) garland(g);

  // Fenster mit Nachthimmel
  const fx = 520;
  const fy = 90;
  const fw = 250;
  const fh = 190;
  g.save();
  g.beginPath();
  g.rect(fx, fy, fw, fh);
  g.clip();
  nightSky(g, fx, fy, fw, fh, r, 28);
  skyline(g, fx, fx + fw, fy + fh, r, { min: 40, max: 110 });
  g.restore();
  g.strokeStyle = '#e8e0cc';
  g.lineWidth = 14;
  g.strokeRect(fx, fy, fw, fh);
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(fx + fw / 2, fy);
  g.lineTo(fx + fw / 2, fy + fh);
  g.stroke();
  // Kurzer Scheibengardine (rot-weiß kariert)
  for (let x = fx; x < fx + fw; x += 25) {
    g.fillStyle = (x / 25) % 2 ? '#c8384a' : '#efe7dc';
    g.fillRect(x, fy, 25, 42);
  }
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let x = fx; x < fx + fw; x += 50) g.fillRect(x, fy + 21, 25, 21);

  // Wanduhr
  clock(g, 1000, 190);
  // Hängeschränke über der Spüle
  for (let i = 0; i < 2; i++) {
    const x = 1225 + i * 160;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(x + 8, 108, 150, 190);
    g.fillStyle = '#7d5a3c';
    g.fillRect(x, 100, 150, 190);
    g.fillStyle = '#946c49';
    roundRect(g, x + 10, 110, 130, 170, 6);
    g.fill();
    g.fillStyle = '#d9c7a0';
    g.fillRect(x + (i ? 20 : 116), 250, 6, 22);
  }

  // Hängelampe über dem Tisch
  g.strokeStyle = '#2a2a33';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(330, 0);
  g.lineTo(330, 150);
  g.stroke();
  g.fillStyle = '#d65a3a';
  g.beginPath();
  g.moveTo(290, 190);
  g.quadraticCurveTo(330, 120, 370, 190);
  g.closePath();
  g.fill();
  g.fillStyle = '#ffe6a6';
  g.beginPath();
  g.ellipse(330, 190, 40, 8, 0, 0, Math.PI * 2);
  g.fill();

  // Herd mit Backofenfenster (unter dem mittleren Regal)
  g.fillStyle = '#d6d2cc';
  roundRect(g, 860, 600, 300, FLOOR_Y - 600, 8);
  g.fill();
  g.fillStyle = '#2b2a30';
  roundRect(g, 890, 650, 240, 110, 10);
  g.fill();
  g.fillStyle = 'rgba(255,150,60,0.35)';
  roundRect(g, 900, 660, 220, 90, 8);
  g.fill();
  g.fillStyle = '#8a8792';
  g.fillRect(890, 628, 240, 8);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = '#4a4752';
    g.beginPath();
    g.arc(905 + i * 70 + 35, 614, 8, 0, Math.PI * 2);
    g.fill();
  }

  // Unterschränke unter der Arbeitsplatte
  g.fillStyle = '#7d5a3c';
  g.fillRect(counter.x1 + 10, counter.y + 20, counter.x2 - counter.x1 - 20, FLOOR_Y - counter.y - 20);
  for (let x = counter.x1 + 16; x < counter.x2 - 30; x += 138) {
    g.fillStyle = '#946c49';
    roundRect(g, x, counter.y + 30, 128, FLOOR_Y - counter.y - 42, 6);
    g.fill();
    g.fillStyle = '#d9c7a0';
    g.fillRect(x + 54, counter.y + 46, 20, 6);
  }

  // Wasserhahn (Schwanenhals) über der Spüle
  const d = ARENAS.kitchen.drips[0];
  g.strokeStyle = '#c9d2dc';
  g.lineCap = 'round';
  g.lineWidth = 14;
  g.beginPath();
  g.moveTo(d.x + 70, counter.y - 4);
  g.lineTo(d.x + 70, d.y - 50);
  g.quadraticCurveTo(d.x + 70, d.y - 96, d.x + 30, d.y - 96);
  g.quadraticCurveTo(d.x, d.y - 96, d.x, d.y - 46);
  g.lineTo(d.x, d.y - 6);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(d.x + 66, counter.y - 10);
  g.lineTo(d.x + 66, d.y - 50);
  g.stroke();
  g.fillStyle = '#9aa6b4';
  roundRect(g, d.x + 50, counter.y - 16, 46, 14, 4);
  g.fill();
  g.fillStyle = '#e0e6ee';
  g.fillRect(d.x + 84, d.y - 20, 30, 10);
  g.lineCap = 'butt';

  // Arbeitsplatte mit Spülbecken
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(counter.x1 + 6, counter.y + 14, counter.x2 - counter.x1, 12);
  const stone = g.createLinearGradient(0, counter.y - 4, 0, counter.y + 22);
  stone.addColorStop(0, '#e4ddd2');
  stone.addColorStop(1, '#9d968c');
  g.fillStyle = stone;
  roundRect(g, counter.x1, counter.y - 4, counter.x2 - counter.x1, 26, 4);
  g.fill();
  g.fillStyle = '#7d8794';
  roundRect(g, d.x - 70, counter.y - 3, 140, 8, 3);
  g.fill();

  // Tisch mit karierter Decke
  g.fillStyle = '#5a3a22';
  for (const lx of [table.x1 + 40, table.x2 - 62]) g.fillRect(lx, table.y + 20, 22, FLOOR_Y - table.y - 20);
  g.fillRect(table.x1 + 40, table.y + 120, table.x2 - table.x1 - 80, 12);
  const top = g.createLinearGradient(0, table.y - 4, 0, table.y + 18);
  top.addColorStop(0, '#c0864c');
  top.addColorStop(1, '#7b4d29');
  g.fillStyle = top;
  roundRect(g, table.x1, table.y - 4, table.x2 - table.x1, 20, 5);
  g.fill();
  for (let x = table.x1 + 20; x < table.x2 - 20; x += 30) {
    g.fillStyle = (x / 30) % 2 < 1 ? '#c8384a' : '#efe7dc';
    g.beginPath();
    g.moveTo(x, table.y + 14);
    g.lineTo(x + 30, table.y + 14);
    g.lineTo(x + 28, table.y + 52);
    g.lineTo(x + 2, table.y + 52);
    g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(table.x1 + 20, table.y + 33, table.x2 - table.x1 - 40, 19);

  // Obstschale (eigene Stange)
  const bx = (bowl.x1 + bowl.x2) / 2;
  // Früchte als Haufen – Oberkante = Stangenhöhe
  const fruits = [
    [-56, 8, 22, '#d23b3b'], [-24, 2, 24, '#7cc242'], [10, 4, 24, '#d23b3b'], [44, 8, 22, '#f2a33a'], [-6, -10, 18, '#8a4bc2'], [24, -8, 16, '#8a4bc2'],
  ];
  for (const [fxo, fyo, fr, c] of fruits) {
    g.fillStyle = c;
    g.beginPath();
    g.arc(bx + fxo, bowl.y + 24 + fyo, fr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.arc(bx + fxo - fr * 0.35, bowl.y + 24 + fyo - fr * 0.35, fr * 0.3, 0, Math.PI * 2);
    g.fill();
  }
  // Banane
  g.strokeStyle = '#f4d64a';
  g.lineWidth = 14;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(bx, bowl.y - 40, 64, Math.PI * 0.28, Math.PI * 0.72);
  g.stroke();
  g.lineCap = 'butt';
  const bg = g.createLinearGradient(0, bowl.y + 20, 0, table.y);
  bg.addColorStop(0, '#5fa8d8');
  bg.addColorStop(1, '#2c5f8a');
  g.fillStyle = bg;
  g.beginPath();
  g.moveTo(bowl.x1 - 6, bowl.y + 24);
  g.lineTo(bowl.x2 + 6, bowl.y + 24);
  g.quadraticCurveTo(bowl.x2 - 10, table.y - 4, bx + 30, table.y - 4);
  g.lineTo(bx - 30, table.y - 4);
  g.quadraticCurveTo(bowl.x1 + 10, table.y - 4, bowl.x1 - 6, bowl.y + 24);
  g.fill();
  g.fillStyle = '#9fd4f5';
  g.beginPath();
  g.ellipse(bx, bowl.y + 24, (bowl.x2 - bowl.x1) / 2 + 6, 7, 0, 0, Math.PI * 2);
  g.fill();

  // Regale mit Gläsern
  shelfBoard(g, shelfL.x1, shelfL.x2, shelfL.y);
  jar(g, shelfL.x1 + 14, shelfL.y - 4, 40, 64, '#e8cf8a');
  jar(g, shelfL.x1 + 62, shelfL.y - 4, 32, 48, '#c97b3a', '#4a8ac9');
  shelfBoard(g, shelfM.x1, shelfM.x2, shelfM.y);
  pot(g, shelfM.x2 - 74, shelfM.y - 4, 56, 44, '#c86a3c');
  jar(g, shelfM.x1 + 14, shelfM.y - 4, 36, 56, '#f0f0e8', '#d6a43a');
  shelfBoard(g, shelfR.x1, shelfR.x2, shelfR.y);
  jar(g, shelfR.x2 - 56, shelfR.y - 4, 40, 70, '#7a4a2a', '#c94a4a');
  jar(g, shelfR.x2 - 100, shelfR.y - 4, 34, 46, '#e8cf8a', '#4aa05a');
  // Kochlöffel an der Wand
  g.strokeStyle = '#b07a46';
  g.lineWidth = 8;
  g.lineCap = 'round';
  for (const [x, a] of [[1290, -0.15], [1330, 0], [1370, 0.15]]) {
    g.beginPath();
    g.moveTo(x, 420);
    g.lineTo(x + Math.sin(a) * 90, 510);
    g.stroke();
  }
  g.lineCap = 'butt';

  // Warmes Lampenlicht
  glowAt(g, 330, 230, 640, '255, 200, 120', 0.2);
  // Fliesenboden (Schachbrett)
  g.fillStyle = '#3d3340';
  g.fillRect(0, GROUND, W, H - GROUND);
  for (let y = FLOOR_Y; y < H; y += 46) for (let x = ((y - FLOOR_Y) / 46) % 2 ? 0 : 46; x < W; x += 92) {
    g.fillStyle = '#e6ddd0';
    g.fillRect(x, y, 46, 46);
  }
  g.fillStyle = 'rgba(30,20,40,0.35)';
  g.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
  // Fußleiste = Lauffläche
  floorEdge(g, '#6b4b33', '#4a3221');
}

function floorEdge(g, top, bottom) {
  const gr = g.createLinearGradient(0, GROUND - 4, 0, FLOOR_Y + 6);
  gr.addColorStop(0, top);
  gr.addColorStop(1, bottom);
  g.fillStyle = gr;
  g.fillRect(0, GROUND - 4, W, FLOOR_Y - GROUND + 10);
  g.fillStyle = 'rgba(255,240,210,0.25)';
  g.fillRect(0, GROUND - 3, W, 3);
}

// ---- Balkon bei Nacht ---------------------------------------------------------------------------

/** Ausschnitt des Himmels (für das Feuerwerk im Silvester-Modus). */
export const BALCONY_SKY = { x: 0, y: 60, w: W, h: 380 };

function paintBalcony(g, season) {
  const r = seeded(5150);
  const [boxL, boxR, line, shelfL, shelfR, house] = ARENAS.balcony.perches;
  const sky = g.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#060b26');
  sky.addColorStop(0.55, '#1a2a66');
  sky.addColorStop(1, '#4a3a7a');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    g.globalAlpha = 0.25 + r() * 0.75;
    g.fillStyle = '#fff';
    const s = r() < 0.12 ? 3 : 2;
    g.fillRect(r() * W, r() * 460, s, s);
  }
  g.globalAlpha = 1;
  // Mond mit Hof
  glowAt(g, 1640, 150, 180, '255, 244, 200', 0.18);
  g.fillStyle = '#fff4c8';
  g.beginPath();
  g.arc(1640, 150, 52, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(200,190,150,0.45)';
  for (const [x, y, rr] of [[-14, -10, 10], [16, 14, 8], [6, -24, 5]]) {
    g.beginPath();
    g.arc(1640 + x, 150 + y, rr, 0, Math.PI * 2);
    g.fill();
  }
  // Stadt: zwei Reihen Silhouetten
  skyline(g, 0, W, 700, r, { min: 120, max: 300, color: '#141a3e', lit: 0.12 });
  skyline(g, 0, W, 740, r, { min: 60, max: 190, color: '#0b0f26', lit: 0.3 });
  // Fernsehturm
  g.fillStyle = '#141a3e';
  g.fillRect(1180, 300, 12, 400);
  g.beginPath();
  g.arc(1186, 360, 26, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ff5f6d';
  g.fillRect(1183, 290, 6, 10);

  // Hauswand links und rechts (Balkon-Nische)
  for (const [x, w] of [[0, 70], [W - 70, 70]]) {
    const wall = g.createLinearGradient(x, 0, x + w, 0);
    wall.addColorStop(0, '#3a2c44');
    wall.addColorStop(1, '#2a2034');
    g.fillStyle = wall;
    g.fillRect(x, 0, w, GROUND);
  }
  // Markise oben
  for (let x = 0; x < W; x += 80) {
    g.fillStyle = (x / 80) % 2 ? '#e8e0d0' : '#c8384a';
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 80, 0);
    g.lineTo(x + 80, 46);
    g.quadraticCurveTo(x + 40, 66, x, 46);
    g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, W, 10);
  // Lichterkette unter der Markise
  g.strokeStyle = 'rgba(30,20,30,0.8)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(70, 70);
  for (let i = 1; i <= 6; i++) g.quadraticCurveTo(70 + (i - 0.5) * 297, 110, 70 + i * 297, 70);
  g.stroke();
  const bulbs = season ? ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'] : ['#ffd77a'];
  for (let i = 0; i < 36; i++) {
    const t = (i + 0.5) / 36;
    const seg = t * 6;
    const f = seg - Math.floor(seg);
    const x = 70 + t * 1782;
    const y = 70 + 4 * f * (1 - f) * 20 + 6;
    glowAt(g, x, y, 22, '255, 220, 140', 0.35);
    g.fillStyle = bulbs[i % bulbs.length];
    g.beginPath();
    g.ellipse(x, y, 5, 7, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Vogelhaus hängt an Ketten von der Markise
  const hx = (house.x1 + house.x2) / 2;
  g.strokeStyle = '#8c8c9c';
  g.lineWidth = 3;
  g.setLineDash([6, 4]);
  for (const cx of [house.x1 + 24, house.x2 - 24]) {
    g.beginPath();
    g.moveTo(cx, 50);
    g.lineTo(cx, house.y - 4);
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = '#c99a5a';
  g.fillRect(hx - 70, house.y + 14, 140, 100);
  g.fillStyle = '#2a1a12';
  g.beginPath();
  g.arc(hx, house.y + 58, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#7b5a3a';
  g.fillRect(hx - 4, house.y + 84, 8, 22);
  g.fillRect(hx - 22, house.y + 90, 44, 6);
  perch(g, house.x1, house.x2, house.y, r, 20);

  // Kräuterregale an den Hauswänden
  for (const s of [shelfL, shelfR]) {
    shelfBoard(g, s.x1, s.x2, s.y, { color: '#8f6a4a', dark: '#5a3e28' });
    pot(g, s.x1 + 14, s.y - 4, 46, 38, '#c86a3c', '#5aa04a');
    pot(g, s.x2 - 62, s.y - 4, 48, 40, '#b85a34', '#6ab25a');
  }

  // Wäscheleinen-Pfosten (die Leine selbst federt und wird live gezeichnet)
  for (const px of [line.x1 - 18, line.x2 + 18]) {
    g.fillStyle = '#6d6a7a';
    g.fillRect(px - 7, line.y - 30, 14, FLOOR_Y - line.y + 30);
    g.fillStyle = '#8d8a9a';
    g.fillRect(px - 20, line.y - 36, 40, 10);
  }

  // Geländer
  const railY = 640;
  g.fillStyle = '#2c2440';
  for (let x = 20; x < W; x += 46) g.fillRect(x, railY, 8, FLOOR_Y - railY);
  g.fillStyle = '#3e3456';
  g.fillRect(0, railY - 14, W, 16);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, railY - 14, W, 3);
  // Blumenkästen am Geländer
  for (const b of [boxL, boxR]) {
    const flowers = ['#ff6f91', '#ffd34d', '#ffffff', '#c58bff'];
    for (let i = 0; i < 14; i++) {
      const x = b.x1 + 16 + (i / 13) * (b.x2 - b.x1 - 32);
      g.strokeStyle = '#3f8a3a';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x, b.y + 4);
      g.lineTo(x + (r() - 0.5) * 10, b.y - 12 - r() * 10);
      g.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const x = b.x1 + 24 + r() * (b.x2 - b.x1 - 48);
      const y = b.y - 14 - r() * 10;
      g.fillStyle = flowers[i % flowers.length];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        g.beginPath();
        g.arc(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 4, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#ffcf3a';
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
    const box = g.createLinearGradient(0, b.y, 0, b.y + 56);
    box.addColorStop(0, '#d0703e');
    box.addColorStop(1, '#8a4224');
    g.fillStyle = box;
    roundRect(g, b.x1, b.y - 2, b.x2 - b.x1, 56, 6);
    g.fill();
    g.fillStyle = 'rgba(255,230,200,0.3)';
    g.fillRect(b.x1 + 6, b.y - 1, b.x2 - b.x1 - 12, 4);
    g.fillStyle = '#4a3428';
    g.fillRect(b.x1 + 8, b.y - 4, b.x2 - b.x1 - 16, 5);
  }
  // Holzdielen
  g.fillStyle = '#6a4a35';
  g.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
  g.strokeStyle = 'rgba(0,0,0,0.3)';
  g.lineWidth = 2;
  for (let y = FLOOR_Y + 22; y < H; y += 22) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const y = FLOOR_Y + Math.floor(r() * 4) * 22;
    const x = r() * W;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + 22);
    g.stroke();
  }
  floorEdge(g, '#8a6448', '#5a3e2a');
  // Mondlicht von rechts
  glowAt(g, 1640, 150, 900, '160, 170, 255', 0.08);
}

// ---- Voliere -----------------------------------------------------------------------------------

function paintAviary(g, season) {
  const r = seeded(7711);
  const perches = ARENAS.aviary.perches;
  // Abendhimmel hinter dem Gitter
  const sky = g.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#20244f');
  sky.addColorStop(0.6, '#5a3a6a');
  sky.addColorStop(1, '#c0705a');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // Ferne Bäume
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = 560 + r() * 120;
    g.fillStyle = r() < 0.5 ? '#2a3a3a' : '#22302f';
    g.beginPath();
    g.ellipse(x, y, 80 + r() * 90, 120 + r() * 80, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#1e2a2a';
  g.fillRect(0, 640, W, GROUND - 640);
  if (season) garland(g);
  // Volierengitter
  g.strokeStyle = 'rgba(210,215,230,0.13)';
  g.lineWidth = 2;
  for (let x = 0; x < W; x += 36) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, GROUND);
    g.stroke();
  }
  for (let y = 0; y < GROUND; y += 36) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  // Rahmenbalken
  g.fillStyle = '#4a3326';
  for (const x of [0, W - 26]) g.fillRect(x, 0, 26, GROUND);
  g.fillRect(0, 0, W, 22);
  g.fillStyle = 'rgba(255,220,180,0.15)';
  g.fillRect(0, 20, W, 3);
  // Schaukelgestell oben
  const sw = ARENAS.aviary.swings[0];
  g.fillStyle = '#6a4a35';
  roundRect(g, sw.px - 60, sw.py - 18, 120, 22, 8);
  g.fill();
  g.fillStyle = '#c9c9d6';
  g.beginPath();
  g.arc(sw.px, sw.py, 9, 0, Math.PI * 2);
  g.fill();

  // Zwei Kletterbäume (Stämme), Äste zu den Stangen
  const trunk = (x, top) => {
    const tg = g.createLinearGradient(x - 30, 0, x + 30, 0);
    tg.addColorStop(0, '#4a3020');
    tg.addColorStop(0.5, '#7a5236');
    tg.addColorStop(1, '#4a3020');
    g.fillStyle = tg;
    g.beginPath();
    g.moveTo(x - 34, FLOOR_Y);
    g.quadraticCurveTo(x - 20, (top + FLOOR_Y) / 2, x - 16, top);
    g.lineTo(x + 16, top);
    g.quadraticCurveTo(x + 20, (top + FLOOR_Y) / 2, x + 34, FLOOR_Y);
    g.fill();
    g.strokeStyle = 'rgba(30,18,10,0.45)';
    g.lineWidth = 3;
    for (let y = top + 30; y < FLOOR_Y - 20; y += 40 + r() * 30) {
      g.beginPath();
      g.moveTo(x - 10 + r() * 6, y);
      g.quadraticCurveTo(x + 4, y + 14, x + r() * 10, y + 30);
      g.stroke();
    }
  };
  trunk(445, 250);
  trunk(1475, 250);
  // Äste: vom Stamm zur Stange
  g.strokeStyle = '#5e3e28';
  g.lineCap = 'round';
  for (const p of perches) {
    const tx = p.x2 < 960 ? 445 : 1475;
    const ex = Math.abs(p.x1 - tx) < Math.abs(p.x2 - tx) ? p.x1 + 20 : p.x2 - 20;
    const inside = tx > p.x1 && tx < p.x2;
    if (inside) continue;
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(tx, p.y + 50);
    g.quadraticCurveTo((tx + ex) / 2, p.y + 30, ex, p.y + 8);
    g.stroke();
  }
  g.lineCap = 'butt';
  // Baumkronen-Blätter (hinter den Ästen, oben)
  for (const cx of [445, 1475]) {
    for (let i = 0; i < 18; i++) {
      g.fillStyle = ['#2f6a3a', '#3a7a44', '#285a32'][i % 3];
      g.beginPath();
      g.ellipse(cx + (r() - 0.5) * 360, 150 + r() * 90, 50 + r() * 30, 34 + r() * 16, r(), 0, Math.PI * 2);
      g.fill();
    }
  }
  // Stangen als Äste mit Blattbüscheln an den Enden
  for (const p of perches) {
    perch(g, p.x1, p.x2, p.y, r, 20);
    for (const ex of [p.x1, p.x2]) {
      for (let k = 0; k < 4; k++) {
        g.fillStyle = k % 2 ? '#4a9a4e' : '#3a8040';
        g.beginPath();
        g.ellipse(ex + (ex === p.x1 ? -8 : 8) + (r() - 0.5) * 20, p.y + 14 + (r() - 0.5) * 16, 16, 8, (ex === p.x1 ? -0.6 : 0.6) + (r() - 0.5), 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // Hängende Kolbenhirse als Deko
  for (const [x, y] of [[300, 120], [1660, 140]]) {
    g.strokeStyle = '#b59a6a';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, 22);
    g.lineTo(x, y);
    g.stroke();
    for (let i = 0; i < 30; i++) {
      g.fillStyle = i % 3 ? '#e8cf8a' : '#c9a75a';
      g.beginPath();
      g.arc(x + (r() - 0.5) * 18, y + r() * 70, 4, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Boden: Sand und Gras, Badeschale
  const fl = g.createLinearGradient(0, FLOOR_Y, 0, H);
  fl.addColorStop(0, '#c9a46a');
  fl.addColorStop(1, '#8a6a3a');
  g.fillStyle = fl;
  g.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(110,80,40,0.35)' : 'rgba(255,240,200,0.3)';
    g.fillRect(r() * W, FLOOR_Y + 6 + r() * (H - FLOOR_Y), 2, 2);
  }
  g.strokeStyle = '#4f8a3a';
  g.lineWidth = 3;
  for (let i = 0; i < 90; i++) {
    const x = r() * W;
    g.beginPath();
    g.moveTo(x, FLOOR_Y + 4);
    g.lineTo(x + (r() - 0.5) * 12, FLOOR_Y - 12 - r() * 14);
    g.stroke();
  }
  // Badeschale
  g.fillStyle = '#8a8a9a';
  g.beginPath();
  g.ellipse(1130, FLOOR_Y + 30, 90, 20, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#6ab8e8';
  g.beginPath();
  g.ellipse(1130, FLOOR_Y + 26, 74, 13, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.4)';
  g.beginPath();
  g.ellipse(1110, FLOOR_Y + 22, 24, 4, 0, 0, Math.PI * 2);
  g.fill();
  floorEdge(g, '#9a7a4a', '#6a5030');
  glowAt(g, 960, 700, 1000, '255, 160, 110', 0.08);
}

// ---- Effekt-Ebene pro Frame ---------------------------------------------------------------------

export class ArenaFx {
  constructor(arenaId, { season = false } = {}) {
    this.arenaId = arenaId;
    this.season = season;
    this.sky = arenaId === 'balcony' && season ? new SkyFireworks(BALCONY_SKY) : null;
  }

  /** Hinter den Vögeln: Kulissen-Animation, Schaukel, Leine, Tropfen, Staubsauger. */
  back(g, game, t, dt, eco) {
    if (this.arenaId === 'room' && !eco) roomFx(g, t);
    this.sky?.draw(g, dt);
    for (const p of game.perches) {
      if (p.kind === 'swing') drawSwing(g, p);
      else if (p.kind === 'line') drawLine(g, p, game, t);
    }
    for (const d of game.drips) drawDrip(g, d, t);
  }

  /** Vor dem Futter, hinter den Vögeln: Staubsauger. */
  vacuum(g, game, t) {
    const v = game.vac;
    if (v.state === 'idle') return;
    if (v.state === 'warn') {
      // Warnung am Rand, von dem er kommt: blinkende Streifen + Düse lugt herein
      const side = v.dir > 0 ? 0 : W;
      const k = 1 - v.t / VAC_WARN;
      const blink = Math.floor(t * 6) % 2;
      g.save();
      g.globalAlpha = 0.25 + 0.35 * blink;
      g.fillStyle = '#ff4a4a';
      g.fillRect(v.dir > 0 ? 0 : W - 26, 0, 26, GROUND);
      g.restore();
      g.save();
      g.translate(side - v.dir * (120 - 90 * k), GROUND);
      g.scale(v.dir, 1);
      drawNozzle(g, t, false);
      g.restore();
      // großes Warnschild über dem Boden
      const x = v.dir > 0 ? 190 : W - 190;
      g.save();
      g.translate(x, GROUND - 230);
      g.scale(1 + 0.06 * blink, 1 + 0.06 * blink);
      g.fillStyle = '#ffd34d';
      g.beginPath();
      g.moveTo(0, -70);
      g.lineTo(72, 56);
      g.lineTo(-72, 56);
      g.closePath();
      g.fill();
      g.strokeStyle = '#1b1b1f';
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = '#1b1b1f';
      g.font = '900 72px "Segoe UI", Roboto, sans-serif';
      g.textAlign = 'center';
      g.fillText('!', 0, 44);
      g.restore();
      return;
    }
    g.save();
    g.translate(v.x, GROUND);
    g.scale(v.dir, 1);
    // Saug-Schlieren vor der Düse
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const ph = (t * 3 + i / 6) % 1;
      const x = 150 + 160 * (1 - ph);
      g.globalAlpha = ph;
      g.beginPath();
      g.moveTo(x, -20 - i * 9);
      g.lineTo(x - 50, -16 - i * 6);
      g.stroke();
    }
    g.globalAlpha = 1;
    drawNozzle(g, t, true);
    g.restore();
  }
}

/** Saugdüse mit Rohr, Ursprung = Bodenmitte der Düse, schaut nach rechts. */
function drawNozzle(g, t, active) {
  // Rohr nach hinten oben aus dem Bild
  g.strokeStyle = '#3e4052';
  g.lineWidth = 18;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-20, -50);
  g.quadraticCurveTo(-200, -200, -330, -900);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(-24, -58);
  g.quadraticCurveTo(-204, -208, -338, -900);
  g.stroke();
  g.lineCap = 'butt';
  // Düse
  g.fillStyle = cachedGradient(g, 'nozzle', () => {
    const body = g.createLinearGradient(0, -60, 0, 0);
    body.addColorStop(0, '#e2483e');
    body.addColorStop(1, '#8e1f1a');
    return body;
  });
  roundRect(g, -110, -58, 220, 52, 16);
  g.fill();
  g.fillStyle = '#2a2a33';
  g.fillRect(-104, -10, 208, 12);
  g.fillStyle = '#ffd34d';
  g.fillRect(-90, -44, 120, 8);
  // Bürstenkante wackelt
  g.fillStyle = '#c9c9d6';
  for (let i = 0; i < 10; i++) g.fillRect(-100 + i * 21, 0, 6, 4 + (active ? Math.abs(Math.sin(t * 30 + i)) * 4 : 0));
}

function roomFx(g, t) {
  for (const x of [720, 1200]) {
    const sway = 6 * Math.sin(t * 1.6 + x);
    g.fillStyle = '#c6466a66';
    g.beginPath();
    g.moveTo(x - 12, 30);
    g.quadraticCurveTo(x + 20, 215, x + sway - 12, 348);
    g.lineTo(x + sway + 12, 348);
    g.quadraticCurveTo(x + 32, 215, x + 12, 30);
    g.fill();
  }
  // Neugieriger Gast im Hintergrund. Alle Spielfiguren bleiben davor.
  const rise = Math.max(0, Math.sin(t * 0.53) - 0.64) / 0.36;
  g.save();
  g.translate(530, 756);
  g.fillStyle = '#42233b';
  g.fillRect(-168, -58, 336, 92);
  if (rise > 0) {
    g.save();
    g.beginPath();
    g.rect(-160, -190, 320, 139);
    g.clip();
    g.translate(0, -6 - rise * 120);
    g.fillStyle = '#b57345';
    g.beginPath();
    g.moveTo(-44, -56);
    g.lineTo(-14, -32);
    g.lineTo(14, -32);
    g.lineTo(44, -56);
    g.lineTo(40, 0);
    g.quadraticCurveTo(0, 65, -40, 0);
    g.fill();
    for (const dir of [-1, 1]) {
      g.fillStyle = '#f6d886';
      g.beginPath();
      g.ellipse(17 * dir, -9, 10, 7, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#18122c';
      g.beginPath();
      g.ellipse(17 * dir + Math.sin(t * 3) * 4, -10, 3, 6, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#553239';
    g.beginPath();
    g.moveTo(-7, 1);
    g.lineTo(7, 1);
    g.lineTo(0, 8);
    g.fill();
    g.restore();
  }
  g.fillStyle = '#663753';
  g.fillRect(-168, -59, 336, 15);
  for (const x of [-176, 138]) g.fillRect(x, -62, 38, 96);
  g.restore();
}

function drawSwing(g, p) {
  const s = p.swing;
  const cx = (p.x1 + p.x2) / 2;
  g.strokeStyle = '#b59a6a';
  g.lineWidth = 5;
  g.setLineDash([7, 5]);
  g.beginPath();
  g.moveTo(s.px - 6, s.py);
  g.lineTo(p.x1 + 14, p.y);
  g.moveTo(s.px + 6, s.py);
  g.lineTo(p.x2 - 14, p.y);
  g.stroke();
  g.setLineDash([]);
  g.save();
  g.translate(cx, p.y);
  g.rotate(p.angle * 0.15); // Sitzfläche bleibt fast waagerecht (so wird auch gelandet)
  g.fillStyle = 'rgba(0,0,0,0.25)';
  roundRect(g, -s.half + 4, 8, s.half * 2, 18, 8);
  g.fill();
  g.fillStyle = cachedGradient(g, 'swing', () => {
    const wood = g.createLinearGradient(0, -2, 0, 20);
    wood.addColorStop(0, '#e0a860');
    wood.addColorStop(1, '#8a5a30');
    return wood;
  });
  roundRect(g, -s.half, -2, s.half * 2, 20, 8);
  g.fill();
  // bunte Perlen an den Seilenden
  for (const [dx, c] of [[-s.half + 14, '#ff5f8a'], [s.half - 14, '#5fd0ff']]) {
    g.fillStyle = c;
    g.beginPath();
    g.arc(dx, -10, 8, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawLine(g, p, game, t) {
  // Durchhängen an der Stelle, wo jemand abgefedert ist (gedämpfte Schwingung)
  const k = p.sag > 0 ? p.sag / 0.35 : 0;
  const depth = 46 * k * Math.cos((1 - k) * 14);
  const sx = Math.max(p.x1 + 40, Math.min(p.x2 - 40, p.sagX || (p.x1 + p.x2) / 2));
  // Vögel, die auf der Leine stehen, drücken sie leicht runter
  let stand = 0;
  let standX = sx;
  for (const b of game.birds) if (b.on === p) {
    stand = 8;
    standX = b.x;
  }
  const mx = stand && !k ? standX : sx;
  const dy = depth + stand;
  const yAt = (x) => p.y + 6 * Math.sin(((x - p.x1) / (p.x2 - p.x1)) * Math.PI) + dy * Math.max(0, 1 - Math.abs(x - mx) / 260);
  g.strokeStyle = '#e8e8f0';
  g.lineWidth = 3;
  g.beginPath();
  for (let x = p.x1 - 18; x <= p.x2 + 18; x += 20) {
    const y = x < p.x1 || x > p.x2 ? p.y - 30 + 30 * (x < p.x1 ? (x - p.x1 + 18) / 18 : (p.x2 + 18 - x) / 18) : yAt(x);
    if (x === p.x1 - 18) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  // Wäsche
  const clothes = [[0.12, '#ff6f91', 'sock'], [0.3, '#5fd0ff', 'shirt'], [0.52, '#ffd34d', 'towel'], [0.72, '#7be35a', 'sock'], [0.88, '#c58bff', 'shirt']];
  for (const [f, c, kind] of clothes) {
    const x = p.x1 + f * (p.x2 - p.x1);
    const y = yAt(x);
    const sway = Math.sin(t * 1.8 + f * 9) * 0.06;
    g.save();
    g.translate(x, y);
    g.rotate(sway);
    g.fillStyle = c;
    if (kind === 'sock') {
      g.fillRect(-10, 4, 20, 46);
      g.beginPath();
      g.ellipse(4, 50, 16, 10, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillRect(-10, 4, 20, 8);
    } else if (kind === 'shirt') {
      g.beginPath();
      g.moveTo(-30, 4);
      g.lineTo(30, 4);
      g.lineTo(44, 24);
      g.lineTo(30, 30);
      g.lineTo(28, 66);
      g.lineTo(-28, 66);
      g.lineTo(-30, 30);
      g.lineTo(-44, 24);
      g.closePath();
      g.fill();
    } else {
      g.fillRect(-34, 4, 68, 56);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(-34, 46, 68, 6);
    }
    g.fillStyle = '#c9a26a';
    g.fillRect(-14, -4, 6, 12);
    g.fillRect(8, -4, 6, 12);
    g.restore();
  }
}

function drawDrip(g, d, t) {
  // Tropfen bildet sich sichtbar an der Tülle (Vorwarnung), fällt dann
  if (!d.drop) {
    const k = Math.min(1, d.clock / d.period);
    const grow = Math.max(0, (k - 0.55) / 0.45);
    if (grow > 0) {
      const r = 3 + grow * 8;
      g.fillStyle = '#8fd3ff';
      g.beginPath();
      g.ellipse(d.x, d.y + r, r * 0.8, r, 0, 0, Math.PI * 2);
      g.fill();
      if (grow > 0.6 && Math.floor(t * 8) % 2) {
        g.strokeStyle = 'rgba(143,211,255,0.7)';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(d.x, d.y + r, r + 8, 0, Math.PI * 2);
        g.stroke();
      }
    }
  } else {
    const dr = d.drop;
    g.fillStyle = '#8fd3ff';
    g.beginPath();
    g.moveTo(dr.x, dr.y - 22);
    g.quadraticCurveTo(dr.x + 11, dr.y - 2, dr.x, dr.y + 4);
    g.quadraticCurveTo(dr.x - 11, dr.y - 2, dr.x, dr.y - 22);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillRect(dr.x - 4, dr.y - 8, 3, 6);
  }
  if (d.splash > 0) {
    const k = d.splash / 0.4;
    g.strokeStyle = `rgba(143,211,255,${k})`;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(d.x, d.splashY ?? GROUND, 40 * (1 - k) + 8, 8 * (1 - k) + 2, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = `rgba(143,211,255,${k})`;
    for (let i = -2; i <= 2; i++) g.fillRect(d.x + i * 12 * (1.4 - k), (d.splashY ?? GROUND) - 20 * (1 - k) * (3 - Math.abs(i)) / 3, 4, 4);
  }
}

/** Feuerwerk am Balkonhimmel (Silvester-Modus): wenige, große Raketen. */
class SkyFireworks {
  constructor(area) {
    this.area = area;
    this.parts = [];
    this.rockets = [];
    this.next = 0.8;
  }

  draw(g, dt) {
    const a = this.area;
    this.next -= dt;
    if (this.next <= 0 && this.rockets.length < 2) {
      this.next = 1.4 + Math.random() * 2;
      const x = a.x + 120 + Math.random() * (a.w - 240);
      this.rockets.push({ x, y: a.y + a.h + 40, vy: -520 - Math.random() * 120, top: a.y + 30 + Math.random() * a.h * 0.45, c: ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(Math.random() * 5)] });
    }
    const rk = [];
    for (const r of this.rockets) {
      r.y += r.vy * dt;
      g.fillStyle = '#ffe9a8';
      g.fillRect(r.x - 2, r.y, 4, 10);
      if (r.y <= r.top) {
        const n = 34;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2;
          const v = 150 + (i % 3) * 30;
          this.parts.push({ x: r.x, y: r.y, vx: Math.cos(ang) * v * 1.4, vy: Math.sin(ang) * v * 1.4, life: 1.7, c: r.c });
        }
      } else rk.push(r);
    }
    this.rockets = rk;
    const keep = [];
    let key = null;
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      p.vy += 70 * dt;
      p.vx *= 1 - 0.9 * dt;
      p.vy *= 1 - 0.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      // Funken einer Rakete: gleiche Farbe und Restzeit → ein gemeinsamer Pfad
      const k = `${p.c}|${Math.min(1, p.life)}`;
      if (k !== key) {
        if (key) g.fill();
        key = k;
        g.globalAlpha = Math.min(1, p.life);
        g.fillStyle = p.c;
        g.beginPath();
      }
      g.rect(p.x - 3.5, p.y - 3.5, 7, 7);
    }
    if (key) g.fill();
    g.globalAlpha = 1;
    this.parts = keep;
  }
}
