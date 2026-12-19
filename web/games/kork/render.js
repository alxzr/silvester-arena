// Korkenknall – Grafik. Kulisse (Dachterrasse über der Stadt bei Nacht, Lichterkette, Bar-Theke)
// wird einmal gemalt, alle Ziele/Flaschen als Sprites vorgerendert; pro Frame nur drawImage + Partikel.
import { W, H, BASE_Y, BOTTLE_H, tiltOf, muzzle, trajectory } from './logic.js';

const TAU = Math.PI * 2;
export const BALLOON_COLORS = ['#ff4f6d', '#4fb4ff', '#7be35a', '#c58bff', '#ff9d3d'];
const FONT = '"Segoe UI", Roboto, sans-serif';

export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c;
}

function sprite(w, h, paint) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.translate(w / 2, h / 2);
  paint(g);
  return c;
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)));
  return `rgb(${ch.join(',')})`;
}

// ---- Kulisse ------------------------------------------------------------------------------------

export function paintScene(g, { season = false, year = null } = {}) {
  const r = seeded(2027);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#070a22');
  sky.addColorStop(0.55, '#1a1846');
  sky.addColorStop(1, '#4a2450');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // Sterne
  for (let i = 0; i < 220; i++) {
    g.globalAlpha = 0.25 + r() * 0.7;
    g.fillStyle = r() < 0.15 ? '#ffe6a8' : '#ffffff';
    const s = r() < 0.1 ? 3 : 2;
    g.fillRect(r() * W, r() * 560, s, s);
  }
  g.globalAlpha = 1;
  // Mond mit Hof
  const halo = g.createRadialGradient(1640, 130, 30, 1640, 130, 220);
  halo.addColorStop(0, 'rgba(255,240,200,0.28)');
  halo.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = halo;
  g.fillRect(1400, 0, 480, 380);
  g.fillStyle = '#fff2c6';
  g.beginPath();
  g.arc(1640, 130, 46, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(200,180,140,0.35)';
  for (const [dx, dy, rr] of [[-14, -10, 9], [12, 14, 7], [16, -16, 5]]) {
    g.beginPath();
    g.arc(1640 + dx, 130 + dy, rr, 0, TAU);
    g.fill();
  }
  // Stadt-Silhouette in zwei Ebenen
  skyline(g, r, 640, '#151638', '#5a5f9a', 0.18);
  skyline(g, r, 720, '#0c0d26', '#ffcf7a', 0.3);
  // Fernsehturm-artige Nadel als Wahrzeichen
  g.fillStyle = '#0c0d26';
  g.fillRect(476, 330, 10, 400);
  g.beginPath();
  g.ellipse(481, 470, 34, 26, 0, 0, TAU);
  g.fill();
  g.fillStyle = '#ff6b6b';
  g.fillRect(478, 318, 6, 14);
  g.fillStyle = '#ffd77a';
  for (let i = -3; i <= 3; i++) g.fillRect(481 + i * 9 - 2, 468, 4, 5);

  if (season) {
    // Wimpelkette quer über den Himmel
    pennants(g, 0, 22, 1920, 22, 80, 30);
    // Leuchtschrift
    const y = year ?? new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0);
    g.save();
    g.translate(960, 205);
    g.font = `900 54px ${FONT}`;
    g.textAlign = 'center';
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(255, 90, 140, 0.18)';
    g.strokeText(`PROSIT ${y}!`, 0, 0);
    g.lineWidth = 4;
    g.strokeStyle = '#ff7aa8';
    g.strokeText(`PROSIT ${y}!`, 0, 0);
    g.restore();
  }

  // Lichterkette (zwei Bögen)
  lightString(g, r, [[0, 70], [480, 150], [960, 70], [1440, 150], [1920, 70]], season);

  // Brüstung & Theke
  const rail = g.createLinearGradient(0, 760, 0, BASE_Y);
  rail.addColorStop(0, '#2d1d33');
  rail.addColorStop(1, '#1a1020');
  g.fillStyle = rail;
  g.fillRect(0, 780, W, BASE_Y - 780);
  g.fillStyle = '#5e3a3a';
  g.fillRect(0, 772, W, 10);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  for (let x = 30; x < W; x += 60) g.fillRect(x, 782, 8, BASE_Y - 782);
  // Thekenplatte (Holz) und Front
  const top = g.createLinearGradient(0, BASE_Y - 6, 0, BASE_Y + 12);
  top.addColorStop(0, '#d79a5b');
  top.addColorStop(1, '#8a5530');
  g.fillStyle = top;
  g.fillRect(0, BASE_Y - 6, W, 18);
  const front = g.createLinearGradient(0, BASE_Y + 12, 0, H);
  front.addColorStop(0, '#5a321c');
  front.addColorStop(1, '#2e180c');
  g.fillStyle = front;
  g.fillRect(0, BASE_Y + 12, W, H - BASE_Y - 12);
  g.fillStyle = 'rgba(255, 210, 140, 0.5)';
  g.fillRect(0, BASE_Y - 6, W, 2);
  // Warmes Licht von unten (Bar-Beleuchtung)
  const glow = g.createLinearGradient(0, 560, 0, BASE_Y);
  glow.addColorStop(0, 'rgba(255,150,90,0)');
  glow.addColorStop(1, 'rgba(255,150,90,0.16)');
  g.fillStyle = glow;
  g.fillRect(0, 560, W, BASE_Y - 560);
  // Deko auf der Theke: Eiskübel und Konfetti
  iceBucket(g, 72, BASE_Y);
  iceBucket(g, W - 72, BASE_Y);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = BALLOON_COLORS[i % 5];
    g.save();
    g.translate(r() * W, BASE_Y - 3 + r() * 8);
    g.rotate(r() * 3);
    g.fillRect(-4, -2, 8, 4);
    g.restore();
  }
}

function skyline(g, r, base, body, light, density) {
  let x = -20;
  while (x < W + 20) {
    const w = 50 + r() * 110;
    const h = 60 + r() * (base > 700 ? 200 : 260);
    g.fillStyle = body;
    g.fillRect(x, base - h, w + 1, H - base + h);
    if (r() < 0.25) {
      g.fillRect(x + w * 0.3, base - h - 26, w * 0.4, 26);
      g.fillRect(x + w / 2 - 2, base - h - 50, 4, 26);
    }
    g.fillStyle = light;
    for (let wy = base - h + 12; wy < 780; wy += 20) for (let wx = x + 8; wx < x + w - 10; wx += 15) if (r() < density) g.fillRect(wx, wy, 6, 9);
    x += w + 4 + r() * 20;
  }
}

function pennants(g, x1, y1, x2, y2, sag, n) {
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x1, y1);
  g.quadraticCurveTo((x1 + x2) / 2, y1 + sag * 2, x2, y2);
  g.stroke();
  const cols = ['#ffd34d', '#ff5f8a', '#5fd0ff', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + 4 * t * (1 - t) * sag;
    g.fillStyle = cols[i % cols.length];
    g.beginPath();
    g.moveTo(px - 14, py);
    g.lineTo(px + 14, py);
    g.lineTo(px, py + 30);
    g.fill();
  }
}

function lightString(g, r, pts, warm) {
  g.strokeStyle = '#3d2a2a';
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
      const y = ay + (by - ay) * t + 6;
      const c = warm ? (k % 2 ? '#ffe3a0' : '#ffb85c') : ['#ff7a8a', '#ffd36b', '#7fe0ff', '#9dff8a'][k % 4];
      const gl = g.createRadialGradient(x, y, 1, x, y, 26);
      gl.addColorStop(0, c);
      gl.addColorStop(0.25, `${c}88`);
      gl.addColorStop(1, `${c}00`);
      g.fillStyle = gl;
      g.fillRect(x - 26, y - 26, 52, 52);
      g.fillStyle = '#fff8e0';
      g.beginPath();
      g.arc(x, y, 5, 0, TAU);
      g.fill();
    }
  }
}

function iceBucket(g, x, y) {
  g.save();
  g.translate(x, y);
  // Flaschenhals im Eis
  g.fillStyle = '#123d2a';
  g.save();
  g.rotate(-0.35);
  g.fillRect(-8, -118, 16, 70);
  g.fillStyle = '#e8c35a';
  g.fillRect(-9, -122, 18, 22);
  g.restore();
  const b = g.createLinearGradient(-46, 0, 46, 0);
  b.addColorStop(0, '#8f98a8');
  b.addColorStop(0.35, '#f2f5fa');
  b.addColorStop(1, '#6d7686');
  g.fillStyle = b;
  g.beginPath();
  g.moveTo(-48, -70);
  g.lineTo(48, -70);
  g.lineTo(36, 0);
  g.lineTo(-36, 0);
  g.closePath();
  g.fill();
  g.fillStyle = '#dfe9f3';
  for (const [dx, dy] of [[-26, -74], [-6, -80], [16, -76], [32, -72]]) g.fillRect(dx - 9, dy - 9, 18, 16);
  g.fillStyle = '#c9ced8';
  g.fillRect(-52, -74, 104, 8);
  g.restore();
}

// ---- Sprites ------------------------------------------------------------------------------------

function balloon(color) {
  return sprite(100, 170, (g) => {
    g.translate(0, -30);
    // Schnur
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 46);
    g.bezierCurveTo(-12, 70, 12, 90, -4, 112);
    g.stroke();
    const grad = g.createRadialGradient(-14, -18, 4, 0, 0, 52);
    grad.addColorStop(0, shade(color, 0.55));
    grad.addColorStop(0.45, color);
    grad.addColorStop(1, shade(color, -0.45));
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, 44);
    g.bezierCurveTo(-52, 30, -48, -46, 0, -46);
    g.bezierCurveTo(48, -46, 52, 30, 0, 44);
    g.fill();
    g.fillStyle = shade(color, -0.3);
    g.beginPath();
    g.moveTo(-7, 50);
    g.lineTo(7, 50);
    g.lineTo(0, 42);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.ellipse(-16, -22, 7, 13, 0.5, 0, TAU);
    g.fill();
  });
}

function starShape(g, r, inner = 0.48, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
}

function starSprite() {
  return sprite(110, 110, (g) => {
    const halo = g.createRadialGradient(0, 0, 10, 0, 0, 54);
    halo.addColorStop(0, 'rgba(255,220,100,0.55)');
    halo.addColorStop(1, 'rgba(255,220,100,0)');
    g.fillStyle = halo;
    g.fillRect(-55, -55, 110, 110);
    starShape(g, 40);
    const grad = g.createLinearGradient(-30, -40, 30, 40);
    grad.addColorStop(0, '#fff6b0');
    grad.addColorStop(0.5, '#ffcc33');
    grad.addColorStop(1, '#d88a00');
    g.fillStyle = grad;
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#fff1a8';
    g.stroke();
    g.fillStyle = '#7a4a00';
    g.beginPath();
    g.arc(-9, -4, 3.5, 0, TAU);
    g.arc(9, -4, 3.5, 0, TAU);
    g.fill();
    g.strokeStyle = '#7a4a00';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 4, 8, 0.3, Math.PI - 0.3);
    g.stroke();
  });
}

function bombSprite() {
  return sprite(100, 110, (g) => {
    g.translate(0, 10);
    const grad = g.createRadialGradient(-10, -12, 3, 0, 0, 36);
    grad.addColorStop(0, '#6b6f86');
    grad.addColorStop(0.5, '#2a2c3c');
    grad.addColorStop(1, '#0d0e16');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, 32, 0, TAU);
    g.fill();
    // rote Banderole
    g.fillStyle = '#d8333f';
    g.beginPath();
    g.ellipse(0, 0, 32, 10, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#fff';
    g.font = `900 13px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BUMM', 0, 1);
    g.fillStyle = '#4a4d60';
    g.fillRect(-9, -40, 18, 12);
    g.strokeStyle = '#c9a36a';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, -40);
    g.quadraticCurveTo(10, -56, 22, -52);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(-12, -15, 7, 4, -0.6, 0, TAU);
    g.fill();
  });
}

function cloverSprite() {
  return sprite(96, 96, (g) => {
    const halo = g.createRadialGradient(0, 0, 8, 0, 0, 48);
    halo.addColorStop(0, 'rgba(140,255,120,0.4)');
    halo.addColorStop(1, 'rgba(140,255,120,0)');
    g.fillStyle = halo;
    g.fillRect(-48, -48, 96, 96);
    g.strokeStyle = '#2f8a2f';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(0, 4);
    g.quadraticCurveTo(8, 26, 2, 40);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate(i * Math.PI / 2 + Math.PI / 4);
      const lg = g.createLinearGradient(0, 0, 0, -32);
      lg.addColorStop(0, '#2fa83a');
      lg.addColorStop(1, '#7de86a');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-26, -14, -18, -36, 0, -24);
      g.bezierCurveTo(18, -36, 26, -14, 0, 0);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -4);
      g.lineTo(0, -20);
      g.stroke();
      g.restore();
    }
  });
}

function pigSprite(wingUp) {
  return sprite(150, 120, (g) => {
    const pink = '#ff9db8';
    const dark = '#e06c8e';
    // Flügel hinten
    wing(g, -6, -22, wingUp, 0.85);
    g.fillStyle = dark;
    for (const lx of [-24, -6, 14, 30]) g.fillRect(lx - 5, 18, 10, 18);
    const body = g.createRadialGradient(-6, -12, 6, 0, 0, 50);
    body.addColorStop(0, '#ffd3e0');
    body.addColorStop(1, pink);
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(0, 4, 46, 32, 0, 0, TAU);
    g.fill();
    // Kopf
    g.beginPath();
    g.arc(40, -6, 24, 0, TAU);
    g.fill();
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(30, -26);
    g.lineTo(36, -42);
    g.lineTo(44, -26);
    g.fill();
    g.fillStyle = '#ff7fa3';
    g.beginPath();
    g.ellipse(60, -2, 9, 11, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#b8456a';
    g.beginPath();
    g.arc(58, -5, 2.4, 0, TAU);
    g.arc(62, 1, 2.4, 0, TAU);
    g.fill();
    g.fillStyle = '#2a1a2a';
    g.beginPath();
    g.arc(44, -12, 3.6, 0, TAU);
    g.fill();
    // Ringelschwanz
    g.strokeStyle = dark;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(-50, -2, 7, 0, 5);
    g.stroke();
    // Glücks-Kleeblatt am Hals
    g.fillStyle = '#3fb84a';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(24 + Math.cos(i * Math.PI / 2) * 5, 16 + Math.sin(i * Math.PI / 2) * 5, 4.5, 0, TAU);
      g.fill();
    }
    wing(g, 2, -18, wingUp, 1);
  });
}

function wing(g, x, y, up, a) {
  g.save();
  g.translate(x, y);
  g.rotate(up ? -0.7 : 0.15);
  g.globalAlpha = a;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-10, -40, -46, -44, -50, -26);
  g.bezierCurveTo(-36, -24, -40, -10, -26, -10);
  g.bezierCurveTo(-24, -2, -10, 2, 0, 0);
  g.fill();
  g.strokeStyle = '#d6dbe8';
  g.lineWidth = 2;
  g.stroke();
  g.restore();
}

function glassSprite() {
  // Sektschale (Champagner-Pyramide)
  return sprite(80, 80, (g) => {
    g.translate(0, 6);
    g.fillStyle = 'rgba(255, 225, 140, 0.8)';
    g.beginPath();
    g.ellipse(0, -18, 28, 7, 0, 0, Math.PI);
    g.lineTo(-28, -18);
    g.fill();
    g.strokeStyle = 'rgba(230, 245, 255, 0.95)';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, -22, 30, 8, 0, 0, TAU);
    g.stroke();
    g.beginPath();
    g.moveTo(-30, -22);
    g.quadraticCurveTo(-26, 2, 0, 4);
    g.quadraticCurveTo(26, 2, 30, -22);
    g.stroke();
    g.fillStyle = 'rgba(255, 220, 120, 0.55)';
    g.beginPath();
    g.moveTo(-27, -16);
    g.quadraticCurveTo(-22, 1, 0, 2);
    g.quadraticCurveTo(22, 1, 27, -16);
    g.fill();
    g.fillStyle = 'rgba(230,245,255,0.9)';
    g.fillRect(-2, 4, 4, 22);
    g.beginPath();
    g.ellipse(0, 28, 16, 4, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#fff';
    for (const [bx, by] of [[-10, -10], [6, -6], [12, -14]]) {
      g.beginPath();
      g.arc(bx, by, 2, 0, TAU);
      g.fill();
    }
  });
}

function traySprite() {
  return sprite(240, 40, (g) => {
    const s = g.createLinearGradient(0, -8, 0, 10);
    s.addColorStop(0, '#f6f1e2');
    s.addColorStop(0.5, '#b9b3a2');
    s.addColorStop(1, '#6f6a5c');
    g.fillStyle = s;
    g.beginPath();
    g.ellipse(0, 0, 112, 11, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#fff8dc';
    g.lineWidth = 2;
    g.stroke();
  });
}

export function corkSprite() {
  return sprite(40, 40, (g) => {
    const c = g.createLinearGradient(-12, 0, 12, 0);
    c.addColorStop(0, '#9a6a3a');
    c.addColorStop(0.4, '#e2b27a');
    c.addColorStop(1, '#8a5a2c');
    g.fillStyle = c;
    // Pilzkopf + Schaft
    g.beginPath();
    g.ellipse(0, -6, 13, 9, 0, Math.PI, 0);
    g.lineTo(13, -4);
    g.lineTo(8, -4);
    g.lineTo(8, 14);
    g.quadraticCurveTo(0, 17, -8, 14);
    g.lineTo(-8, -4);
    g.lineTo(-13, -4);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(90,50,20,0.45)';
    for (const [x, y] of [[-3, 4], [3, 9], [-4, -8], [5, -9], [1, 0]]) g.fillRect(x, y, 2, 2);
    g.strokeStyle = '#c9c9d4';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-9, -3);
    g.lineTo(9, -3);
    g.stroke();
  });
}

/** Sektflasche in Spielerfarbe (Folie + Etikett mit Namen); Ursprung = Flaschenboden. */
export function bottleSprite(color, name) {
  const w = 120;
  const h = BOTTLE_H + 20;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.translate(w / 2, h - 4);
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
  // Glas
  const glass = g.createLinearGradient(-half, 0, half, 0);
  glass.addColorStop(0, '#05190f');
  glass.addColorStop(0.3, '#1d5a3a');
  glass.addColorStop(0.55, '#0f3d26');
  glass.addColorStop(1, '#041309');
  path();
  g.fillStyle = glass;
  g.fill();
  // Folie (Spielerfarbe)
  const foil = g.createLinearGradient(-neck - 4, 0, neck + 4, 0);
  foil.addColorStop(0, shade(color, -0.45));
  foil.addColorStop(0.35, shade(color, 0.35));
  foil.addColorStop(0.6, color);
  foil.addColorStop(1, shade(color, -0.5));
  g.fillStyle = foil;
  g.beginPath();
  g.moveTo(-neck - 2, -BOTTLE_H + 4);
  g.lineTo(neck + 2, -BOTTLE_H + 4);
  g.lineTo(neck + 3, -176);
  g.quadraticCurveTo(0, -168, -neck - 3, -176);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 1.5;
  for (let y = -BOTTLE_H + 14; y < -180; y += 7) {
    g.beginPath();
    g.moveTo(-neck, y);
    g.lineTo(neck, y + 2);
    g.stroke();
  }
  // Etikett
  g.fillStyle = '#f7ecd2';
  roundRect(g, -half + 4, -112, half * 2 - 8, 70, 8);
  g.fill();
  g.fillStyle = color;
  g.fillRect(-half + 4, -112, half * 2 - 8, 14);
  g.fillRect(-half + 4, -56, half * 2 - 8, 6);
  g.fillStyle = '#3a2a1a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let fs = 20;
  const label = String(name ?? '').slice(0, 14);
  do {
    g.font = `900 ${fs}px ${FONT}`;
    fs--;
  } while (g.measureText(label).width > half * 2 - 14 && fs > 9);
  g.fillText(label, 0, -78);
  g.fillStyle = shade(color, -0.25);
  g.font = `800 9px ${FONT}`;
  g.fillText('BRUT · PRESTIGE', 0, -63);
  // Glanzstreifen
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.beginPath();
  g.moveTo(-half + 10, -10);
  g.lineTo(-half + 16, -10);
  g.lineTo(-half + 16, -128);
  g.quadraticCurveTo(-24, -160, -10, -178);
  g.lineTo(-12, -180);
  g.quadraticCurveTo(-30, -160, -half + 10, -126);
  g.closePath();
  g.fill();
  return c;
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

function haloSprite(color, r = 120) {
  return sprite(r * 2, r * 2, (g) => {
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, r);
    gr.addColorStop(0, `${color}88`);
    gr.addColorStop(1, `${color}00`);
    g.fillStyle = gr;
    g.fillRect(-r, -r, r * 2, r * 2);
  });
}

let SPR = null;
export function sprites() {
  if (SPR) return SPR;
  SPR = {
    balloons: BALLOON_COLORS.map(balloon),
    gold: balloon('#ffc83a'),
    star: starSprite(),
    bomb: bombSprite(),
    clover: cloverSprite(),
    pig: [pigSprite(false), pigSprite(true)],
    glass: glassSprite(),
    tray: traySprite(),
    cork: corkSprite(),
    lucky: haloSprite('#7dff6a', 140),
    flash: haloSprite('#fff3c4', 90),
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
    case 'balloon': return blit(g, S.balloons[t.color % S.balloons.length], t.x, t.y + 30 * s, wob, s);
    case 'goldBalloon': return blit(g, S.gold, t.x, t.y + 30 * s, wob, s);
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
      blit(g, S.bomb, t.x, t.y - 10 * s, t.rot * 0.3 + wob * 0.5, s);
      // Funken an der Lunte
      const fx = t.x + 22 * s;
      const fy = t.y - 62 * s;
      for (let i = 0; i < 4; i++) {
        const a = time * 20 + i * 1.7;
        g.fillStyle = i % 2 ? '#ffd34d' : '#ff7a2e';
        g.fillRect(fx + Math.cos(a) * 7 - 2, fy + Math.sin(a * 1.3) * 7 - 2, 4, 4);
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

export function drawCork(g, c) {
  const S = sprites();
  // Schaumspur
  g.fillStyle = 'rgba(255, 248, 225, 0.5)';
  for (let i = 0; i < c.trail.length; i++) {
    const p = c.trail[i];
    const k = (i + 1) / c.trail.length;
    g.globalAlpha = 0.45 * k;
    g.beginPath();
    g.arc(p[0], p[1], 3 + 5 * k, 0, TAU);
    g.fill();
  }
  g.globalAlpha = 1;
  blit(g, S.cork, c.x, c.y, c.rot);
}

/**
 * Flasche zeichnen: geneigt in Zielrichtung, Rückstoß, Ladehemmung, Korken steckt (bereit) oder kommt hoch.
 * @param {{x:number,angle:number,recoil:number,reload:number,jam:number,lucky:number,aim:any,away:boolean}} b
 */
export function drawBottle(g, b, img, color, time, { reloadMax = 0.8, preview = true } = {}) {
  const S = sprites();
  const tilt = tiltOf(b.angle);
  const shake = b.jam > 0 ? Math.sin(time * 60) * 3 : 0;
  if (b.lucky > 0) {
    g.globalAlpha = Math.min(1, b.lucky) * (0.6 + 0.3 * Math.sin(time * 6));
    g.drawImage(S.lucky, b.x - 140, BASE_Y - 260);
    g.globalAlpha = 1;
  }
  if (b.aim && preview) {
    const pts = trajectory(b.x, b.aim.angle, b.aim.power, 0.55, 0.045);
    g.fillStyle = color;
    pts.forEach((p, i) => {
      g.globalAlpha = 0.95 - i / pts.length * 0.8;
      g.beginPath();
      g.arc(p.x, p.y, 7 - i * 0.35, 0, TAU);
      g.fill();
    });
    g.globalAlpha = 1;
  }
  g.save();
  g.translate(b.x + shake, BASE_Y);
  g.rotate(tilt);
  const back = b.recoil * 16;
  g.translate(0, back * 0.6);
  g.scale(1 + b.recoil * 0.06, 1 - b.recoil * 0.08);
  // Schatten
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(0, 2, 48, 8, 0, 0, TAU);
  g.fill();
  g.globalAlpha = b.away ? 0.45 : 1;
  g.drawImage(img, -img.width / 2, -img.height + 4);
  // Korken in der Mündung: kommt beim Nachladen hoch
  const ready = b.jam <= 0 ? 1 - Math.min(1, b.reload / reloadMax) : 0;
  if (ready > 0) {
    g.save();
    g.beginPath();
    g.rect(-30, -BOTTLE_H - 40, 60, 46);
    g.clip();
    g.drawImage(S.cork, -20, -BOTTLE_H - 18 + (1 - ready) * 30);
    g.restore();
  }
  g.globalAlpha = 1;
  g.restore();
  if (b.recoil > 0.5) {
    // Mündungsblitz
    const m = muzzle(b.x, b.angle);
    g.globalAlpha = (b.recoil - 0.5) * 2;
    g.drawImage(S.flash, m.x - 90, m.y - 90);
    g.globalAlpha = 1;
  }
}

// ---- Effekte ------------------------------------------------------------------------------------

export class Fx {
  constructor() {
    this.list = [];
    this.shake = 0;
  }

  popup(x, y, text, color, size = 46) {
    x = Math.max(140, Math.min(W - 140, x));
    y = Math.max(150, Math.min(H - 90, y));
    this.list.push({ k: 'text', x, y, text, color, size, life: 1.15, max: 1.15 });
  }

  /** Ballon platzt: Gummifetzen + Ring */
  pop(x, y, color) {
    this.list.push({ k: 'ring', x, y, life: 0.25, max: 0.25, c: '#ffffff', r0: 20, r1: 80 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + Math.random() * 0.3;
      const v = 200 + Math.random() * 260;
      this.list.push({ k: 'shred', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18, life: 0.8, max: 0.8, c: color });
    }
  }

  confetti(x, y, n = 26) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = 150 + Math.random() * 420;
      this.list.push({ k: 'shred', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 220, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 16, life: 1.4, max: 1.4, c: BALLOON_COLORS[i % 5] });
    }
  }

  sparkle(x, y, color = '#ffd34d', n = 16) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const v = 260 + (i % 2) * 140;
      this.list.push({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.6, max: 0.6, c: color });
    }
    this.list.push({ k: 'ring', x, y, life: 0.35, max: 0.35, c: color, r0: 10, r1: 110 });
  }

  shards(x, y) {
    for (let i = 0; i < 14; i++) {
      const a = -Math.PI * Math.random();
      const v = 180 + Math.random() * 320;
      this.list.push({ k: 'shard', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 20, life: 0.9, max: 0.9 });
    }
    for (let i = 0; i < 8; i++) this.list.push({ k: 'drop', x, y, vx: (Math.random() - 0.5) * 300, vy: -100 - Math.random() * 200, life: 0.8, max: 0.8 });
  }

  boom(x, y) {
    this.shake = Math.max(this.shake, 0.45);
    this.list.push({ k: 'ring', x, y, life: 0.5, max: 0.5, c: '#fff3c4', r0: 30, r1: 200, fill: true });
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * TAU;
      const v = 250 + Math.random() * 560;
      this.list.push({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, life: 0.8, max: 0.8, c: ['#ffd34d', '#ff8a3d', '#ff4a4a', '#fff'][i % 4] });
    }
    for (let i = 0; i < 8; i++) this.list.push({ k: 'smoke', x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 40, life: 1.4, max: 1.4, r: 30 + Math.random() * 20 });
  }

  /** Sektschaum aus der Mündung */
  foam(x, y, angle, color) {
    for (let i = 0; i < 16; i++) {
      const a = angle + (Math.random() - 0.5) * 0.7;
      const v = 140 + Math.random() * 380;
      this.list.push({ k: 'foam', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.55 + Math.random() * 0.3, max: 0.85, c: i % 4 ? '#fff6dc' : color });
    }
  }

  puff(x, y) {
    for (let i = 0; i < 5; i++) this.list.push({ k: 'smoke', x, y, vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 40, life: 1, max: 1, r: 14 + Math.random() * 12 });
  }

  draw(g, dt) {
    this.shake = Math.max(0, this.shake - dt);
    const keep = [];
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const a = p.life / p.max;
      if (p.k === 'text') {
        const age = p.max - p.life;
        p.y -= 80 * dt;
        const sc = age < 0.12 ? 0.6 + age / 0.12 * 0.6 : age < 0.22 ? 1.2 - (age - 0.12) * 2 : 1;
        g.globalAlpha = Math.min(1, a * 2.5);
        g.font = `900 ${Math.round(p.size * sc)}px ${FONT}`;
        g.textAlign = 'center';
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(10,6,20,0.8)';
        g.strokeText(p.text, p.x, p.y);
        g.fillStyle = p.color;
        g.fillText(p.text, p.x, p.y);
      } else if (p.k === 'spark' || p.k === 'foam' || p.k === 'drop') {
        p.vy += (p.k === 'foam' ? 700 : 900) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = a;
        g.fillStyle = p.k === 'drop' ? '#ffe28a' : p.c;
        const s = p.k === 'foam' ? 9 * a + 3 : 6;
        if (p.k === 'foam') {
          g.beginPath();
          g.arc(p.x, p.y, s, 0, TAU);
          g.fill();
        } else g.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      } else if (p.k === 'shred' || p.k === 'shard') {
        p.vy += 700 * dt;
        p.vx *= 1 - 1.2 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        g.globalAlpha = Math.min(1, a * 2);
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        if (p.k === 'shard') {
          g.fillStyle = 'rgba(220,240,255,0.85)';
          g.beginPath();
          g.moveTo(-6, -3);
          g.lineTo(7, 0);
          g.lineTo(-2, 5);
          g.fill();
        } else {
          g.fillStyle = p.c;
          g.fillRect(-7, -4, 14, 8);
        }
        g.restore();
      } else if (p.k === 'ring') {
        const r = p.r0 + (1 - a) * (p.r1 - p.r0);
        g.globalAlpha = a;
        g.strokeStyle = p.c;
        g.lineWidth = 10 * a + 2;
        g.beginPath();
        g.arc(p.x, p.y, r, 0, TAU);
        g.stroke();
        if (p.fill) {
          g.fillStyle = `rgba(255, 190, 90, ${0.4 * a})`;
          g.fill();
        }
      } else if (p.k === 'smoke') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = 0.4 * a;
        g.fillStyle = '#9a96b0';
        g.beginPath();
        g.arc(p.x, p.y, p.r * (1.6 - a * 0.6), 0, TAU);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    this.list = keep;
  }
}

/** Feuerwerk am Stadthimmel (Silvester-Modus), sparsam und hinter allen Zielen. */
export class SkyFireworks {
  constructor() {
    this.parts = [];
    this.next = 0.6;
  }

  draw(g, dt) {
    this.next -= dt;
    if (this.next <= 0) {
      this.next = 1.4 + Math.random() * 2.4;
      const x = 120 + Math.random() * (W - 240);
      const y = 120 + Math.random() * 260;
      const c = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(Math.random() * 5)];
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * TAU;
        const v = 90 + (i % 3) * 30;
        this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.6, c });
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
      g.globalAlpha = Math.min(1, p.life) * 0.6;
      g.fillStyle = p.c;
      g.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    g.globalAlpha = 1;
    this.parts = keep;
  }
}
