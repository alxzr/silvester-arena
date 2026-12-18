// Partikel-Feuerwerk für Canvas (Lobby-Hintergrund, Siegerehrung, Mitternacht).
import { sound } from './sound.js';

const PALETTE = ['#ffcc33', '#ff5fa2', '#33d6e0', '#7be35a', '#ffffff', '#ff8a3d', '#b48cff'];

export class Fireworks {
  constructor(canvas, { intensity = 0.3, withSound = false, maxSparks = 600 } = {}) {
    this.maxSparks = maxSparks;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.rockets = [];
    this.sparks = [];
    this.intensity = intensity; // Raketen pro Sekunde
    this.withSound = withSound;
    this.running = false;
    this.last = 0;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      this.frame(Math.min(0.05, (t - this.last) / 1000));
      this.last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.rockets = [];
    this.sparks = [];
  }

  launch(x = null, color = null) {
    const { width: W, height: H } = this.canvas;
    this.rockets.push({
      x: x ?? W * (0.1 + Math.random() * 0.8),
      y: H + 10,
      vx: (Math.random() - 0.5) * 80,
      vy: -(H * (0.75 + Math.random() * 0.45)),
      fuse: 0.9 + Math.random() * 0.5,
      color: color ?? PALETTE[Math.floor(Math.random() * PALETTE.length)],
    });
    if (this.withSound) sound.whistle();
  }

  burst(x, y, color) {
    // Obergrenze schützt schwache TV-Prozessoren
    const n = Math.min(70 + Math.floor(Math.random() * 50), Math.max(0, this.maxSparks - this.sparks.length));
    const ring = Math.random() < 0.3;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = ring ? 260 : 60 + Math.random() * 260;
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 1.2 + Math.random() * 0.8,
        age: 0,
        color: Math.random() < 0.15 ? '#ffffff' : color,
      });
    }
    if (this.withSound) sound.boom();
  }

  frame(dt) {
    const { g } = this;
    const { width: W, height: H } = this.canvas;
    if (Math.random() < this.intensity * dt) this.launch();
    if (!this.rockets.length && !this.sparks.length) {
      // Restschleier vollständig entfernen (destination-out blendet nie ganz auf 0 aus)
      if (this.dirty) { g.clearRect(0, 0, W, H); this.dirty = false; }
      return;
    }
    this.dirty = true;

    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';

    for (const r of this.rockets) {
      r.vy += 380 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.fuse -= dt;
      g.fillStyle = '#ffe9a8';
      g.fillRect(r.x - 2, r.y - 2, 4, 6);
      if (r.fuse <= 0 || r.vy > -40) {
        r.dead = true;
        this.burst(r.x, r.y, r.color);
      }
    }
    this.rockets = this.rockets.filter((r) => !r.dead);

    for (const s of this.sparks) {
      s.age += dt;
      s.vx *= 1 - 1.4 * dt;
      s.vy = s.vy * (1 - 1.4 * dt) + 120 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = 1 - s.age / s.life;
      if (k <= 0) continue;
      g.globalAlpha = k;
      g.fillStyle = s.color;
      const r = 2.4 * k + 0.8;
      g.fillRect(s.x - r, s.y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    this.sparks = this.sparks.filter((s) => s.age < s.life);
  }
}
