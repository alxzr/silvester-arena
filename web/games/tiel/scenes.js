// Haubenalarm – bewegliche Teile der Arenen, pro Bild gezeichnet: Schaukel, Wäscheleine, Wassertropfen,
// Staubsauger, neugieriger Gast und Silvester-Feuerwerk. Die festen Kulissen malt rooms.js einmal beim Start;
// alles hier sitzt auf denselben Koordinaten. Starre Teile sind Sprites (einmal gemalt, dann nur gestempelt).
import { W, GROUND, VAC_WARN } from './logic.js';
import { roundRect, makeCanvas } from './render.js';
import { seeded } from './seeded.js';
import { BALCONY_SKY, ROOM_WINDOW, SOFA_EDGE } from './rooms.js';
import { LIP, LIP_H, shade } from './diorama.js';
import { SCENE_TOP, INK } from '../kit/bits.js';

/** Starres Teil in lokalen Koordinaten [x0, y0, x1, y1], einmal gemalt. */
const props = new Map();
function prop(g, key, [x0, y0, x1, y1], paint) {
  let c = props.get(key);
  if (!c) {
    const res = 1; // Canvas nie feiner als 1920 × 992
    c = makeCanvas(Math.ceil((x1 - x0) * res), Math.ceil((y1 - y0) * res));
    const pg = c.getContext('2d');
    pg.scale(res, res);
    pg.translate(-x0, -y0);
    pg.lineJoin = 'round';
    paint(pg);
    props.set(key, c);
  }
  g.drawImage(c, x0, y0, x1 - x0, y1 - y0);
}

/** Tintenkontur um den aktuellen Pfad, dann Füllung. */
function inked(g, fill, w = 4) {
  g.strokeStyle = INK;
  g.lineWidth = w * 2;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
}

// ---- Effekt-Ebene pro Frame ---------------------------------------------------------------------

export class ArenaFx {
  constructor(arenaId, { season = false } = {}) {
    this.arenaId = arenaId;
    this.season = season;
    this.sky = arenaId === 'balcony' && season ? new SkyFireworks(BALCONY_SKY) : null;
  }

  /** Hinter den Vögeln: Kulissen-Animation, Schaukel, Leine, Tropfen, Staubsauger. */
  back(g, game, t, dt, eco, calm = eco) {
    if (this.arenaId === 'room' && !eco) roomFx(g, t);
    if (!calm) this.sky?.draw(g, dt); // Balkon-Feuerwerk (Silvester) nur bei voller Bewegung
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
      g.fillRect(v.dir > 0 ? 0 : W - 26, -SCENE_TOP, 26, GROUND + SCENE_TOP); // bis zur Kopfleiste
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
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(0, -70);
      g.lineTo(72, 56);
      g.lineTo(-72, 56);
      g.closePath();
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = INK;
      g.font = "800 72px 'Bricolage Grotesque', 'Nunito', sans-serif";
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
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-20, -50);
  g.quadraticCurveTo(-200, -200, -330, -900);
  for (const [c, w] of [[INK, 23], ['#4d5068', 15]]) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke();
  }
  g.lineCap = 'butt';
  // Bürstenkante wackelt
  g.fillStyle = '#c9c9d6';
  for (let i = 0; i < 10; i++) g.fillRect(-100 + i * 21, 0, 6, 4 + (active ? Math.abs(Math.sin(t * 30 + i)) * 4 : 0));
  prop(g, 'nozzle', [-114, -70, 114, 3], (p) => {
    roundRect(p, -44, -66, 56, 26, 8);
    inked(p, '#4d5068');
    roundRect(p, -110, -54, 220, 52, 16);
    inked(p, '#C4392F');
    p.save();
    p.clip();
    p.fillStyle = '#E8594E';
    p.fillRect(-110, -54, 220, 12);
    p.fillStyle = '#ffd34d';
    p.fillRect(-90, -34, 120, 8);
    p.fillStyle = '#2a2a33';
    p.fillRect(-110, -13, 220, 12);
    p.restore();
  });
}

function roomFx(g, t) {
  // Vorhang: Die äußere Bahn bewegt sich im Luftzug (hängt an der Stange, x = Bildkoordinaten der Kulisse)
  for (const x of [662, 1258]) {
    const s = x < 960 ? 1 : -1;
    const sway = 5 * Math.sin(t * 1.6 + x);
    g.beginPath();
    g.moveTo(x + 8 * s, 44);
    g.lineTo(x + 28 * s, 44);
    g.quadraticCurveTo(x + 13 * s, 200, x + sway + 22 * s, 332);
    g.quadraticCurveTo(x + sway + 10 * s, 341, x + sway - 2 * s, 332);
    g.quadraticCurveTo(x - 4 * s, 200, x + 8 * s, 44);
    g.fillStyle = '#9c4461';
    g.fill();
  }
  // Neugieriger Gast hinter dem Sofa: taucht genau an der Oberkante der Lehne auf
  const rise = Math.max(0, Math.sin(t * 0.53) - 0.64) / 0.36;
  if (!(rise > 0)) return;
  const e = SOFA_EDGE;
  g.save();
  g.beginPath();
  g.rect(e.x - e.half, e.y - 140, e.half * 2, 140);
  g.clip();
  g.translate(e.x - 40, e.y + 66 - rise * 112);
  prop(g, 'guest', [-54, -68, 54, 62], (p) => {
    p.beginPath();
    p.moveTo(-44, -56);
    p.lineTo(-14, -34);
    p.quadraticCurveTo(0, -38, 14, -34);
    p.lineTo(44, -56);
    p.quadraticCurveTo(48, -20, 40, 2);
    p.lineTo(44, 60);
    p.lineTo(-44, 60);
    p.lineTo(-40, 2);
    p.quadraticCurveTo(-48, -20, -44, -56);
    p.closePath();
    inked(p, '#9a633f');
    p.fillStyle = '#6e3f38';
    for (const d of [-1, 1]) {
      p.beginPath();
      p.moveTo(38 * d, -46);
      p.lineTo(20 * d, -33);
      p.lineTo(37 * d, -26);
      p.fill();
    }
    p.beginPath();
    p.moveTo(-6, 4);
    p.lineTo(6, 4);
    p.lineTo(0, 11);
    p.closePath();
    inked(p, '#553239', 1);
    for (const d of [-1, 1]) for (const y of [8, 15]) {
      p.beginPath();
      p.moveTo(14 * d, y);
      p.lineTo(40 * d, y + (y - 11) * 1.4);
      p.lineWidth = 2;
      p.stroke();
    }
    for (const d of [-1, 1]) {
      p.beginPath();
      p.ellipse(17 * d, -9, 10, 8, 0, 0, Math.PI * 2);
      inked(p, '#f6d886', 1.5);
    }
  });
  g.fillStyle = '#18122c';
  g.beginPath();
  for (const dir of [-1, 1]) {
    const x = 17 * dir + Math.sin(t * 3) * 4;
    g.moveTo(x + 3, -9);
    g.ellipse(x, -9, 3, 6, 0, 0, Math.PI * 2);
  }
  g.fill();
  g.restore();
}

/** Schaukel: Sitzfläche liegt waagerecht genau auf p.y (dort landet die Logik), von p.x1 bis p.x2. */
function drawSwing(g, p) {
  const s = p.swing;
  const cx = (p.x1 + p.x2) / 2;
  g.beginPath();
  g.moveTo(s.px - 8, s.py);
  g.lineTo(p.x1 + 14, p.y);
  g.moveTo(s.px + 8, s.py);
  g.lineTo(p.x2 - 14, p.y);
  g.strokeStyle = INK;
  g.lineWidth = 9;
  g.stroke();
  g.strokeStyle = '#C3A76E';
  g.lineWidth = 4;
  g.stroke();
  g.save();
  g.translate(cx, p.y);
  prop(g, `swing${s.half}`, [-s.half - 8, -24, s.half + 8, 34], (c) => {
    c.beginPath();
    c.rect(-s.half, 0, s.half * 2, 24);
    inked(c, '#B98347', 5);
    c.fillStyle = shade('#B98347', -0.35);
    c.fillRect(-s.half, 17, s.half * 2, 7);
    c.fillStyle = LIP;
    c.fillRect(-s.half, 0, s.half * 2, LIP_H);
    // bunte Perlen an den Seilenden
    for (const [dx, col] of [[-s.half + 14, '#ff5f8a'], [s.half - 14, '#5fd0ff']]) {
      c.beginPath();
      c.arc(dx, -12, 7, 0, Math.PI * 2);
      inked(c, col, 3);
    }
  });
  g.restore();
}

const CLOTHES = [[0.12, '#d95f7f', 'sock'], [0.3, '#4fa9cf', 'shirt'], [0.52, '#d9b445', 'towel'], [0.72, '#69b04f', 'sock'], [0.88, '#a077cf', 'shirt']];
function drawLine(g, p, game, t) {
  // Durchhängen an der Stelle, wo jemand abgefedert ist (gedämpfte Schwingung). In Ruhe ist die Leine
  // straff und liegt genau auf p.y – der Landekante.
  const k = p.sag > 0 ? p.sag / 0.35 : 0;
  const dy = 46 * k * Math.cos((1 - k) * 14);
  const mx = Math.max(p.x1 + 40, Math.min(p.x2 - 40, p.sagX || (p.x1 + p.x2) / 2));
  const yAt = (x) => p.y + dy * Math.max(0, 1 - Math.abs(x - mx) / 260);
  // Die schrägen Enden an den Pfosten gehören zur Kulisse (rooms.js)
  if (Math.abs(dy) < 0.5) {
    g.fillStyle = INK;
    g.fillRect(p.x1, p.y - 4, p.x2 - p.x1, 12);
    g.fillStyle = LIP;
    g.fillRect(p.x1, p.y, p.x2 - p.x1, 5);
  } else {
    g.beginPath();
    g.moveTo(p.x1, p.y + 2);
    for (let x = p.x1 + 20; x < p.x2; x += 20) g.lineTo(x, yAt(x) + 2);
    g.lineTo(p.x2, p.y + 2);
    for (const [c, w] of [[INK, 12], [LIP, 5]]) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
  }
  // Wäsche samt Klammern
  for (const [f, c, kind] of CLOTHES) {
    const x = Math.round(p.x1 + f * (p.x2 - p.x1));
    const step = Math.round(Math.sin(t * 1.8 + f * 9) * SWAY);
    g.translate(x, yAt(x));
    prop(g, kind + c + step, GARMENT[kind], (q) => {
      q.rotate((step / SWAY) * 0.06);
      garment(q, kind, c);
    });
    g.translate(-x, -yAt(x));
  }
}

/** Wäsche schwingt in festen Stellungen (je 2 · SWAY + 1 Sprites): kleiner als ein Pixel je Schritt, ohne Drehen beim Stempeln. */
const SWAY = 6;
const GARMENT = { sock: [-19, -7, 27, 69], shirt: [-49, -8, 49, 77], towel: [-41, -8, 41, 73] };
function garment(g, kind, c) {
  g.translate(0, 4); // Oberkante unter der Leine
  g.beginPath();
  if (kind === 'sock') {
    g.moveTo(-11, 4);
    g.lineTo(11, 4);
    g.lineTo(11, 42);
    g.quadraticCurveTo(28, 48, 20, 60);
    g.lineTo(-4, 60);
    g.quadraticCurveTo(-13, 56, -11, 4);
  } else if (kind === 'shirt') {
    g.moveTo(-30, 4);
    g.lineTo(-10, 4);
    g.quadraticCurveTo(0, 14, 10, 4);
    g.lineTo(30, 4);
    g.lineTo(44, 24);
    g.lineTo(30, 32);
    g.lineTo(28, 68);
    g.lineTo(-28, 68);
    g.lineTo(-30, 32);
    g.lineTo(-44, 24);
  } else g.rect(-34, 4, 68, 60);
  g.closePath();
  inked(g, c, 3);
  g.save();
  g.clip();
  g.fillStyle = shade(c, -0.25); // Schattenseite rechts
  g.fillRect(kind === 'sock' ? 5 : 16, 0, 60, 80);
  g.fillStyle = shade(c, 0.6);
  if (kind === 'sock') g.fillRect(-14, 14, 28, 7);
  else if (kind === 'towel') g.fillRect(-34, 46, 68, 7);
  g.restore();
  for (const x of [-15, 8]) {
    g.beginPath();
    g.rect(x, -4, 7, 15);
    inked(g, '#b98347', 1.5);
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
    this.rnd = seeded(1231); // nicht Math.random (Zufallsquelle der Spiellogik)
  }

  draw(g, dt) {
    const a = this.area;
    this.next -= dt;
    if (this.next <= 0 && this.rockets.length < 2) {
      const rr = this.rnd;
      this.next = 1.4 + rr() * 2;
      const x = a.x + 120 + rr() * (a.w - 240);
      this.rockets.push({ x, y: a.y + a.h + 40, vy: -520 - rr() * 120, top: a.y + 30 + rr() * a.h * 0.45, c: ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(rr() * 5)] });
    }
    const rk = [];
    for (const r of this.rockets) {
      r.y += r.vy * dt;
      if (!a.solid(r.x, r.y)) {
        g.fillStyle = '#ffe9a8';
        g.fillRect(r.x - 2, r.y, 4, 10);
      }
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
      if (!a.solid(p.x, p.y)) g.rect(p.x - 3.5, p.y - 3.5, 7, 7); // hinter Häusern und Regalen verdeckt
    }
    if (key) g.fill();
    g.globalAlpha = 1;
    this.parts = keep;
  }
}

/** Mini-Feuerwerk im Fenster (Silvester-Modus), sehr sparsam. */
export class WindowFireworks {
  constructor() {
    this.parts = [];
    this.next = 1;
    this.rnd = seeded(2027); // nicht Math.random (Zufallsquelle der Spiellogik)
  }

  draw(g, dt) {
    const v = ROOM_WINDOW;
    this.next -= dt;
    if (this.next <= 0) {
      const r = this.rnd;
      this.next = 1.2 + r() * 2.2;
      const x = v.x + 40 + r() * (v.w - 80);
      const y = v.y + 26 + r() * (v.h * 0.42);
      const c = ['#ff5f8a', '#ffd34d', '#5fd0ff', '#7be35a', '#c58bff'][Math.floor(r() * 5)];
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        this.parts.push({ x, y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70, life: 1.3, c });
      }
    }
    g.save();
    g.beginPath();
    g.rect(v.x, v.y, v.w, v.h);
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
      if (!v.bars.some((q) => p.x > q.x - 1 && p.x < q.x + q.w + 1 && p.y > q.y - 1 && p.y < q.y + q.h + 1)) g.rect(p.x - 1.5, p.y - 1.5, 3, 3); // hinter den Sprossen
    }
    if (key) g.fill();
    g.restore();
    g.globalAlpha = 1;
    this.parts = keep;
  }
}
