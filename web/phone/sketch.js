// Wiederverwendbare Zeichenfläche fürs Handy (Avatar, Malen & Raten, …).
// Striche: { c: Farbe, w: Breite relativ zur Flächenbreite, p: [x,y,x,y,…] normiert 0..1 }
import { drawStroke } from '../games/draw/shared.js';

export class Sketch {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ color: () => string, size: () => number, background?: string,
   *           onStart?(stroke), onPoints?(pts:number[]), onEnd?(),
   *           tap?(pt:number[]): any[]|null, canStart?(): boolean, onChange?() }} o
   *   tap: liefert Striche (z. B. Sticker) statt einen neuen Strich zu beginnen; canStart: false = nichts tun;
   *   onChange: nach jedem Strich, Rückgängig, Löschen, Laden.
   */
  constructor(canvas, o) {
    this.canvas = canvas;
    this.o = o;
    this.g = canvas.getContext('2d');
    this.strokes = [];
    this.steps = []; // Anzahl Striche je Rückgängig-Schritt (Sticker = mehrere Striche)
    this.active = null;
    this.bg = o.background ?? '#fffdf7';
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.redraw();
  }

  redraw() {
    const { width: W, height: H } = this.canvas;
    this.g.fillStyle = this.bg;
    this.g.fillRect(0, 0, W, H);
    for (const s of this.strokes) drawStroke(this.g, s, W, H);
  }

  norm(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  }

  down(e) {
    if (this.active !== null) return;
    e.preventDefault();
    if (this.o.canStart && !this.o.canStart()) return;
    const placed = this.o.tap?.(this.norm(e));
    if (placed) {
      this.addStrokes(placed);
      return;
    }
    this.canvas.setPointerCapture(e.pointerId);
    this.active = e.pointerId;
    const s = { c: this.o.color(), w: this.o.size(), p: this.norm(e) };
    this.strokes.push(s);
    this.steps.push(1);
    drawStroke(this.g, s, this.canvas.width, this.canvas.height);
    this.o.onStart?.(s);
  }

  move(e) {
    if (e.pointerId !== this.active) return;
    const s = this.strokes[this.strokes.length - 1];
    const from = s.p.length;
    const added = [];
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e]) {
      const [x, y] = this.norm(ev);
      if (Math.abs(x - s.p[s.p.length - 2]) + Math.abs(y - s.p[s.p.length - 1]) < 0.002) continue;
      s.p.push(x, y);
      added.push(x, y);
    }
    if (!added.length) return;
    drawStroke(this.g, s, this.canvas.width, this.canvas.height, from);
    this.o.onPoints?.(added);
  }

  up(e) {
    if (e.pointerId !== this.active) return;
    this.active = null;
    this.o.onEnd?.();
    this.o.onChange?.();
  }

  /** Mehrere Striche als ein Schritt (ein „Rückgängig“ entfernt alle). */
  addStrokes(list) {
    if (!list?.length) return;
    for (const s of list) {
      this.strokes.push(s);
      drawStroke(this.g, s, this.canvas.width, this.canvas.height);
    }
    this.steps.push(list.length);
    this.o.onChange?.();
  }

  undo() {
    const n = this.steps.pop() ?? 1;
    this.strokes.splice(Math.max(0, this.strokes.length - n));
    this.redraw();
    this.o.onChange?.();
  }

  clear() {
    this.strokes = [];
    this.steps = [];
    this.redraw();
    this.o.onChange?.();
  }

  load(strokes) {
    this.strokes = (strokes || []).map((s) => ({ ...s, p: [...s.p] }));
    this.steps = this.strokes.map(() => 1);
    this.redraw();
    this.o.onChange?.();
  }

  setBackground(c) {
    this.bg = c;
    this.redraw();
  }

  destroy() {
    this.ro.disconnect();
  }
}
