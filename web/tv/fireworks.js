// Partikel-Feuerwerk und Konfetti für Canvas (Lobby-Hintergrund, Ergebnis, Siegerehrung, Mitternacht).
//
// Für schwache TV-WebViews gebaut: kein shadowBlur, sondern vorgerenderte Leucht-Sprites,
// additive Mischung („lighter“) und Nachleuchten über ein langsames Ausblenden der Leinwand.
// Bei ruckelnder Darstellung senkt sich die Partikelzahl von selbst (quality), dazu kommt die
// Grafik-Stufe des TV (web/tv/perf.js: weniger Funken, ab Stufe 2 geringere Canvas-Auflösung).
// Das Nachleuchten blendet nur den Bereich aus, in dem zuletzt gezeichnet wurde – ein vollflächiges
// „destination-out“ war bei ruhigem Lobby-Feuerwerk der mit Abstand teuerste Schritt.
import { sound } from './sound.js';
import { perf, sizeCanvas } from './perf.js';

const PALETTE = ['#F2C14E', '#FF5FA2', '#2ED3E6', '#FFF4DC', '#FF7A3D', '#B38CFF', '#E8473F', '#6FB8FF', '#3FBF7F'];
const GOLD = '#ffc46b';
const GRAVITY = 150; // px/s² für Funken
const TAU = Math.PI * 2;

const FADE_FRAMES = 24; // nach so vielen Bildern ist ein Funke ausgeblendet (0,8^24 < 0,5 %)

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---- Leucht-Sprites (einmal je Farbe vorgerendert) -----------------------------------
const sprites = new Map();
function sprite(color) {
  let s = sprites.get(color);
  if (s) return s;
  const n = 64;
  s = document.createElement('canvas');
  s.width = n;
  s.height = n;
  const g = s.getContext('2d');
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.12, '#ffffff');
  grad.addColorStop(0.22, color);
  grad.addColorStop(0.5, hexA(color, 0.28));
  grad.addColorStop(1, hexA(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  sprites.set(color, s);
  return s;
}

function hexA(hex, a) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}

/** Kugelförmige Verteilung, auf 2D projiziert – wirkt wie eine echte Kugelbombe statt einer Scheibe. */
function sphereDir() {
  const z = rnd(-1, 1);
  const a = Math.random() * TAU;
  const r = Math.sqrt(1 - z * z);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// Bombentypen mit Gewicht (je höher, desto häufiger)
const SHELLS = [
  ['peony', 5], ['chrysanthemum', 4], ['willow', 2], ['ring', 2], ['crossette', 2], ['palm', 2], ['crackle', 3], ['double', 2],
];
const SHELL_TOTAL = SHELLS.reduce((s, [, w]) => s + w, 0);
function randomShell() {
  let r = Math.random() * SHELL_TOTAL;
  for (const [name, w] of SHELLS) if ((r -= w) < 0) return name;
  return 'peony';
}

export class Fireworks {
  constructor(canvas, { intensity = 0.3, withSound = false, maxSparks = 600 } = {}) {
    this.maxSparksBase = maxSparks;
    this.canvas = canvas;
    // logische Größe (Koordinaten); die interne Auflösung kann darunter liegen (perf)
    this.w = canvas.width;
    this.h = canvas.height;
    this.g = canvas.getContext('2d');
    this.boxes = []; // Zeichenbereiche der letzten Bilder (fürs Ausblenden)
    this.fadeBox = null;
    this.rockets = [];
    this.sparks = [];
    this.intensity = intensity; // Raketen pro Sekunde
    this.withSound = withSound;
    this.running = false;
    this.last = 0;
    this.quality = 1; // 0.4 … 1, sinkt bei langsamen Bildern
    this.slow = 0;
    // Ruhige Mitte (Anteile der Breite, Mitternacht): Zufallsraketen steigen seitlich auf; wer doch in der Mitte
    // startet (gezielte Salven, Handy-Raketen), blüht klein und hoch oben – die Schrift darunter bleibt frei.
    this.calm = null; // { x0, x1, top }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      const raw = (t - this.last) / 1000;
      this.adapt(raw);
      this.frame(Math.min(0.05, raw));
      this.last = t;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  get maxSparks() {
    return perf.particles(this.maxSparksBase);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.rockets = [];
    this.sparks = [];
    this.boxes = [];
    this.fadeBox = null;
  }

  /** Bildrate beobachten: ruckelt es (nur solange etwas fliegt), werden Bomben kleiner. */
  adapt(dt) {
    if (!this.sparks.length || dt > 0.25) return; // Tab im Hintergrund o. Ä. nicht werten
    this.slow = this.slow * 0.95 + (dt > 0.028 ? 1 : 0) * 0.05;
    if (this.slow > 0.5) this.quality = Math.max(0.4, this.quality - 0.01);
    else if (this.slow < 0.1) this.quality = Math.min(1, this.quality + 0.002);
  }

  launch(x = null, color = null, type = null) {
    if (!this.running) return;
    const { w: W, h: H } = this;
    const calm = this.calm;
    const side = () => (Math.random() < 0.5 ? rnd(0.04, calm.x0 - 0.08) : rnd(calm.x1 + 0.08, 0.96)); // Blüten ragen weit
    const x0 = x ?? W * (calm ? side() : rnd(0.12, 0.88));
    const high = !!calm && x0 > W * calm.x0 && x0 < W * calm.x1;
    // Zielhöhe 12–45 % von oben (ruhige Mitte: ganz oben); Steiggeschwindigkeit passend zur Rakete mit Schwerkraft 380
    const peak = H * (high ? rnd(0.05, calm.top) : rnd(0.12, 0.45));
    const vy = -Math.sqrt(2 * 380 * (H + 10 - peak));
    // Ohne ruhige Mitte leicht zur Bildmitte hin; mit ruhiger Mitte nie hinein
    const vx = !calm ? (W / 2 - x0) * rnd(0.02, 0.09) + rnd(-30, 30) : high ? rnd(-15, 15) : Math.sign(x0 - W / 2) * rnd(0, 25);
    this.rockets.push({
      x: x0,
      y: H + 10,
      vx,
      vy,
      color: color ?? pick(PALETTE),
      type: type ?? randomShell(),
      scale: high ? 0.55 : 1,
      emit: 0,
    });
    if (this.withSound) sound.whistle();
  }

  room(n) {
    return Math.max(0, Math.min(perf.particles(Math.round(n * this.quality)), this.maxSparks - this.sparks.length));
  }

  add(x, y, vx, vy, o) {
    this.sparks.push({ x, y, vx, vy, age: 0, life: 1.5, size: 3, drag: 1.3, grav: 1, color: '#fff', ...o });
  }

  burst(x, y, color = pick(PALETTE), type = randomShell(), scale = 1) {
    this.onBurst?.(x,y,color);
    const second = pick(PALETTE.filter((c) => c !== color));
    // kurzer Lichtblitz im Zentrum
    this.add(x, y, 0, 0, { life: 0.22, size: 70, flash: true, grav: 0, color });
    const s = rnd(330, 440) * (this.w / 1920) * scale; // Ausbreitung
    if (type === 'ring') {
      const n = this.room(60);
      const tilt = rnd(0.25, 1);
      const rot = Math.random() * TAU;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const px = Math.cos(a) * s;
        const py = Math.sin(a) * s * tilt;
        this.add(x, y, px * Math.cos(rot) - py * Math.sin(rot), px * Math.sin(rot) + py * Math.cos(rot), { life: rnd(1.3, 1.7), color });
      }
      // kleiner Kern in Zweitfarbe
      for (let i = 0, m = this.room(24); i < m; i++) {
        const [dx, dy] = sphereDir();
        this.add(x, y, dx * s * 0.35, dy * s * 0.35, { life: rnd(0.9, 1.2), color: second, size: 2.4 });
      }
    } else if (type === 'willow') {
      for (let i = 0, n = this.room(70); i < n; i++) {
        const [dx, dy] = sphereDir();
        const v = s * rnd(0.75, 1);
        this.add(x, y, dx * v, dy * v, { life: rnd(2.6, 3.4), color: GOLD, drag: 1.7, grav: 0.55, size: 2.4, trail: 0.06, fadeTo: '#ff9b3d' });
      }
    } else if (type === 'palm') {
      const arms = 7 + Math.floor(Math.random() * 3);
      for (let i = 0; i < arms && this.room(1); i++) {
        const a = (i / arms) * TAU + rnd(-0.15, 0.15);
        const v = s * rnd(0.9, 1.15);
        this.add(x, y, Math.cos(a) * v, Math.sin(a) * v - 40, { life: rnd(1.8, 2.2), color: GOLD, size: 4.5, drag: 1.1, trail: 0.025, fadeTo: color });
      }
      for (let i = 0, n = this.room(30); i < n; i++) {
        const [dx, dy] = sphereDir();
        this.add(x, y, dx * s * 0.5, dy * s * 0.5, { life: rnd(0.8, 1.1), color, size: 2.2 });
      }
    } else if (type === 'crossette') {
      for (let i = 0, n = this.room(14); i < n; i++) {
        const a = (i / n) * TAU;
        this.add(x, y, Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8, { life: rnd(0.55, 0.7), color, size: 3.8, drag: 0.9, trail: 0.05, split: true });
      }
    } else {
      // peony, chrysanthemum, crackle, double: Kugelbombe mit Varianten
      const n = this.room(type === 'double' ? 140 : 110 + Math.random() * 30);
      for (let i = 0; i < n; i++) {
        const [dx, dy] = sphereDir();
        const v = s * rnd(0.88, 1.04);
        const o = { life: rnd(1.3, 1.8), color };
        if (type === 'double') o.color = i % 2 ? color : second;
        if (type === 'peony' && Math.random() < 0.5) o.fadeTo = second; // Farbwechsel im Flug
        if (type === 'chrysanthemum') { o.trail = 0.07; o.fadeTo = GOLD; o.size = 2.6; }
        if (type === 'crackle') { o.crackle = true; o.color = Math.random() < 0.5 ? color : GOLD; o.life = rnd(1.0, 1.3); }
        if (Math.random() < 0.08) o.color = '#ffffff';
        if (Math.random() < 0.12) o.strobe = Math.random() * 10; // Flimmern zum Ende hin
        this.add(x, y, dx * v, dy * v, o);
      }
    }
    if (this.withSound) sound.boom();
  }

  frame(dt) {
    const { w: W, h: H } = this;
    // interne Auflösung nach Grafik-Stufe/Anzeige (Größenwechsel leert die Leinwand – selten)
    const g = sizeCanvas(this.canvas, W, H, perf.resolution(), this.g);
    if (Math.random() < this.intensity * dt) this.launch();
    if (!this.rockets.length && !this.sparks.length) {
      // Restschleier vollständig entfernen (destination-out blendet nie ganz auf 0 aus)
      if (this.dirty) { g.clearRect(0, 0, W, H); this.dirty = false; }
      this.boxes = [];
      this.fadeBox = null;
      return;
    }
    this.dirty = true;

    // Nachleuchten: alte Bilder langsam ausblenden → Schweife ohne eigene Linien. Nur dort, wo in den
    // letzten FADE_FRAMES Bildern gezeichnet wurde; was aus diesem Bereich herausfällt, ist praktisch
    // schon unsichtbar und wird gelöscht.
    const fade = unionBox(this.boxes);
    if (this.fadeBox) for (const [x, y, w, h] of subtractBox(this.fadeBox, fade)) g.clearRect(x, y, w, h);
    this.fadeBox = fade;
    g.globalAlpha = 1;
    if (fade) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(fade[0], fade[1], fade[2] - fade[0], fade[3] - fade[1]);
    }
    g.globalCompositeOperation = 'lighter';
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const mark = (x, y, r) => {
      if (x - r < box[0]) box[0] = x - r;
      if (y - r < box[1]) box[1] = y - r;
      if (x + r > box[2]) box[2] = x + r;
      if (y + r > box[3]) box[3] = y + r;
    };

    // Raketen mit Funkenschweif
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.vy += 380 * dt;
      r.vx *= 1 - 0.3 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.emit += dt;
      while (r.emit > 0.03) {
        r.emit -= 0.03;
        if (this.sparks.length < this.maxSparks) {
          this.add(r.x + rnd(-2, 2), r.y + rnd(0, 6), rnd(-30, 30), rnd(-20, 40), { life: rnd(0.1, 0.28), size: 1.5, color: '#ff9b3d', drag: 4 });
        }
      }
      g.globalAlpha = 1;
      g.drawImage(sprite('#ffe9a8'), r.x - 7, r.y - 7, 14, 14);
      mark(r.x, r.y, 7);
      if (r.vy > -30) {
        this.rockets[i] = this.rockets[this.rockets.length - 1];
        this.rockets.pop();
        this.burst(r.x, r.y, r.color, r.type, r.scale);
      }
    }

    const sp = this.sparks;
    const born = [];
    for (let i = sp.length - 1; i >= 0; i--) {
      const s = sp[i];
      s.age += dt;
      if (s.age >= s.life) {
        if (s.crackle && Math.random() < 0.6 * this.quality) {
          // Knistern: winzige weiße Blitze am Ende
          for (let k = 0; k < 2; k++) born.push({ x: s.x + rnd(-6, 6), y: s.y + rnd(-6, 6), vx: 0, vy: 0, age: 0, life: rnd(0.05, 0.12), size: rnd(4, 7), drag: 0, grav: 0, color: '#fffbe6', delay: rnd(0, 0.25) });
        }
        if (s.split) {
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * TAU + Math.atan2(s.vy, s.vx) + Math.PI / 4;
            born.push({ x: s.x, y: s.y, vx: Math.cos(a) * 160 + s.vx * 0.3, vy: Math.sin(a) * 160 + s.vy * 0.3, age: 0, life: rnd(0.7, 0.95), size: 2.4, drag: 1.4, grav: 1, color: s.color });
          }
        }
        sp[i] = sp[sp.length - 1];
        sp.pop();
        continue;
      }
      if (s.delay > 0) { s.delay -= dt; s.age = 0; continue; }
      const k = 1 - s.age / s.life;
      const drag = 1 - s.drag * dt;
      s.vx *= drag;
      s.vy = s.vy * drag + GRAVITY * s.grav * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.trail && Math.random() < s.trail * 60 * dt * this.quality && sp.length + born.length < this.maxSparks) {
        born.push({ x: s.x, y: s.y, vx: rnd(-8, 8), vy: rnd(0, 20), age: 0, life: rnd(0.35, 0.7), size: 1.6, drag: 2, grav: 0.4, color: s.fadeTo ?? s.color });
      }
      if (s.strobe !== undefined && k < 0.45 && ((s.age * 14 + s.strobe) | 0) % 2) continue;
      if (s.flash) {
        g.globalAlpha = k * 0.55;
        const r = s.size * (1.4 - k * 0.4);
        g.drawImage(sprite(s.color), s.x - r, s.y - r, r * 2, r * 2);
        mark(s.x, s.y, r);
        continue;
      }
      g.globalAlpha = k < 0.3 ? k / 0.3 : 1;
      const color = s.fadeTo && k < 0.55 ? s.fadeTo : s.color;
      const r = (s.size * (0.55 + 0.45 * k)) * 2.6;
      g.drawImage(sprite(color), s.x - r, s.y - r, r * 2, r * 2);
      mark(s.x, s.y, r);
    }
    for (const b of born) sp.push(b);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    // Bereich dieses Bildes merken (ganzzahlig, mit Rand für Kantenglättung und geringere Auflösung)
    this.boxes.push(box[0] <= box[2] ? [Math.max(0, Math.floor(box[0]) - 3), Math.max(0, Math.floor(box[1]) - 3), Math.min(W, Math.ceil(box[2]) + 3), Math.min(H, Math.ceil(box[3]) + 3)] : null);
    if (this.boxes.length > FADE_FRAMES) this.boxes.shift();
  }
}

/** Vereinigung der Rechtecke [x0,y0,x1,y1] (null = nichts gezeichnet). */
function unionBox(list) {
  let u = null;
  for (const b of list) {
    if (!b) continue;
    if (!u) u = [...b];
    else {
      if (b[0] < u[0]) u[0] = b[0];
      if (b[1] < u[1]) u[1] = b[1];
      if (b[2] > u[2]) u[2] = b[2];
      if (b[3] > u[3]) u[3] = b[3];
    }
  }
  return u;
}

/** Teile von a, die nicht in b liegen, als Liste [x, y, w, h]. */
export function subtractBox(a, b) {
  if (!a) return [];
  const rect = (x0, y0, x1, y1) => (x1 > x0 && y1 > y0 ? [[x0, y0, x1 - x0, y1 - y0]] : []);
  if (!b || b[0] >= a[2] || b[2] <= a[0] || b[1] >= a[3] || b[3] <= a[1]) return rect(...a);
  const y0 = Math.max(a[1], b[1]);
  const y1 = Math.min(a[3], b[3]);
  return [
    ...rect(a[0], a[1], a[2], y0), // oben
    ...rect(a[0], y1, a[2], a[3]), // unten
    ...rect(a[0], y0, Math.min(a[2], b[0]), y1), // links
    ...rect(Math.max(a[0], b[2]), y0, a[2], y1), // rechts
  ];
}

// ---- Konfetti ----------------------------------------------------------------------
const CONFETTI = ['#F2C14E', '#FF5FA2', '#2ED3E6', '#FFF4DC', '#B38CFF', '#FF7A3D', '#3FBF7F'];

/** Konfetti-Regen für Ergebnis und Siegerehrung. Läuft nur, solange Teilchen fliegen. */
export class Confetti {
  constructor(canvas, { max = 260 } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.max = max;
    this.items = [];
    this.raf = 0;
  }

  /** Kanonenschuss von (x,y) nach oben (Winkel in Grad, 0 = senkrecht). */
  cannon(x, y, n = 90, angle = 0, spread = 50, colors = CONFETTI) {
    n = perf.particles(n);
    for (let i = 0; i < n && this.items.length < this.max; i++) {
      const a = ((angle + rnd(-spread / 2, spread / 2)) * Math.PI) / 180;
      const v = rnd(700, 1250);
      this.items.push(this.piece(x, y, Math.sin(a) * v, -Math.cos(a) * v, colors));
    }
    this.run();
  }

  /** Sanfter Regen von oben über die ganze Breite. */
  rain(n = 80, colors = CONFETTI) {
    const W = this.canvas.width;
    n = perf.particles(n);
    for (let i = 0; i < n && this.items.length < this.max; i++) {
      this.items.push(this.piece(rnd(0, W), rnd(-400, -20), rnd(-40, 40), rnd(60, 160), colors));
    }
    this.run();
  }

  piece(x, y, vx, vy, colors) {
    return { x, y, vx, vy, w: rnd(10, 18), h: rnd(6, 10), rot: rnd(0, TAU), vr: rnd(-8, 8), flip: rnd(0, TAU), vf: rnd(6, 14), sway: rnd(0, TAU), color: pick(colors) };
  }

  run() {
    if (this.raf) return;
    let last = performance.now();
    const loop = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      this.frame(dt);
      this.raf = this.items.length ? requestAnimationFrame(loop) : 0;
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.items = [];
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  frame(dt) {
    const { g } = this;
    const { width: W, height: H } = this.canvas;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const p = it[i];
      // Luftwiderstand: schnell gebremst, dann flatternd mit Endgeschwindigkeit nach unten
      p.vx *= 1 - 2.2 * dt;
      p.vy = p.vy * (1 - 2.2 * dt) + 520 * dt;
      p.sway += dt * 3;
      p.x += (p.vx + Math.sin(p.sway) * 40) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vf * dt;
      if (p.y > H + 30) {
        it[i] = it[it.length - 1];
        it.pop();
        continue;
      }
      const c = Math.cos(p.rot);
      const s = Math.sin(p.rot);
      const f = Math.cos(p.flip); // Drehung um die eigene Achse → Breite pulsiert
      g.setTransform(c * f, s * f, -s, c, p.x, p.y);
      g.fillStyle = p.color;
      g.globalAlpha = 0.65 + 0.35 * Math.abs(f); // Rückseite etwas dunkler
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
  }
}
