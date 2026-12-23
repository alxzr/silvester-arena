// Zeichenfläche des Avatar-Editors: malt auf ein Blatt { strokes, past }, das sich austauschen lässt (Figur ↔ leeres Blatt).
// Striche: { c: Farbe, w: Breite relativ zur Flächenbreite, p: [x,y,x,y,…] normiert 0..1, dazu Merker des Editors }
import { drawStroke } from '../games/draw/shared.js';

/** Grenzen des TV (web/core/room.js, sanitizeStrokes): Werte je Strich und insgesamt. */
const STROKE_VALUES = 1200;
const TOTAL_VALUES = 12000;

/** Neues Blatt; past = frühere Stände für „Rückgängig“ (Striche selbst ändern sich nach dem Loslassen nicht mehr). */
export const sheet = (strokes = []) => ({ strokes: strokes.map((s) => ({ ...s, p: [...s.p] })), past: [] });

/** Abstand Punkt–Strecke (normiert). */
function gap(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

/** Trifft ein Radierer mit Radius r an (x, y) diesen Strich? */
export function hits(s, x, y, r) {
  const { p } = s;
  const near = r + s.w / 2;
  if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= near;
  for (let i = 0; i + 3 < p.length; i += 2) if (gap(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= near) return true;
  return false;
}

export class Sketch {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ sheet: object, max: number, pen: () => object, rubber?: () => number,
   *           tap?: (pt:number[]) => any[]|null, onFull?: () => void, onChange?: () => void }} o
   *   max: höchstens so viele Striche; pen: Merkmale des nächsten Strichs ({ c, w, … }); rubber: Radius > 0 = getroffene
   *   Striche ganz entfernen; tap: liefert Striche (Sticker) statt einen neuen Strich zu beginnen; onFull: Blatt voll.
   */
  constructor(canvas, o) {
    this.canvas = canvas;
    this.o = o;
    this.g = canvas.getContext('2d');
    this.sheet = o.sheet;
    this.bg = null; // null = durchsichtig
    this.clip = null;
    this.active = null; // Zeiger, der gerade malt
    this.live = null; // Strich, der gerade entsteht
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }

  get strokes() { return this.sheet.strokes; }

  /** Anderes Blatt auflegen: Hintergrund (null = durchsichtig) und Ausschnitt gehören dazu. */
  use(next, { bg = null, clip = null } = {}) {
    this.finish();
    this.sheet = next;
    this.bg = bg;
    this.clip = clip;
    this.resize();
  }

  resize() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !h) return;
    this.canvas.width = w; // setzt auch den alten Ausschnitt zurück
    this.canvas.height = h;
    this.clip?.(this.g, w, h);
    this.redraw();
  }

  redraw() {
    const { width: W, height: H } = this.canvas;
    this.g.clearRect(0, 0, W, H);
    if (this.bg) {
      this.g.fillStyle = this.bg;
      this.g.fillRect(0, 0, W, H);
    }
    for (const s of this.strokes) drawStroke(this.g, s, W, H);
  }

  /** Stelle des Zeigers, normiert und ungeklemmt. */
  at(e) {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }

  /** Stand vor einer Änderung merken (ein „Rückgängig“ führt genau hierher zurück). */
  remember() {
    this.sheet.past.push([...this.strokes]);
    if (this.sheet.past.length > 60) this.sheet.past.shift();
  }

  full(extra = 1) {
    return this.strokes.length + extra > this.o.max || this.strokes.reduce((n, s) => n + s.p.length, 0) + 2 >= TOTAL_VALUES;
  }

  down(e) {
    if (this.active !== null) return;
    e.preventDefault();
    const pt = clamp(this.at(e));
    const placed = this.o.tap?.(pt);
    if (placed) return this.add(placed);
    const r = this.o.rubber?.() ?? 0;
    if (!r && this.full()) return this.o.onFull?.();
    this.canvas.setPointerCapture(e.pointerId);
    this.active = e.pointerId;
    this.radius = r;
    this.wiped = false;
    this.live = null;
    if (r) {
      this.last = pt;
      return this.wipe(pt);
    }
    this.remember();
    this.begin(pt);
  }

  begin(pt) {
    this.values = this.strokes.reduce((n, s) => n + s.p.length, 0) + 2;
    this.live = { ...this.o.pen(), p: [...pt] };
    this.strokes.push(this.live);
    drawStroke(this.g, this.live, this.canvas.width, this.canvas.height);
  }

  move(e) {
    if (e.pointerId !== this.active) return;
    const events = e.getCoalescedEvents?.() ?? [];
    let from = this.live?.p.length ?? 0;
    const flush = () => {
      if (this.live && this.live.p.length > from) drawStroke(this.g, this.live, this.canvas.width, this.canvas.height, from);
    };
    for (const ev of events.length ? events : [e]) {
      const raw = this.at(ev);
      const pt = clamp(raw);
      if (this.radius) {
        // schnelle Wischer: dazwischen nachsehen, damit kein Strich durchrutscht
        const [x, y] = this.last;
        const n = Math.max(1, Math.ceil(Math.hypot(pt[0] - x, pt[1] - y) / this.radius));
        for (let i = 1; i <= n; i++) this.wipe([x + ((pt[0] - x) * i) / n, y + ((pt[1] - y) * i) / n]);
        this.last = pt;
        continue;
      }
      const inside = raw.every((v) => v >= 0 && v <= 1);
      if (!this.live) {
        // draußen gewesen: Wieder drin geht es mit einem neuen Strich weiter (gleicher „Rückgängig“-Schritt)
        if (!inside || this.full()) continue;
        this.begin(pt);
        from = 2;
        continue;
      }
      const { p } = this.live;
      if (Math.abs(pt[0] - p[p.length - 2]) + Math.abs(pt[1] - p[p.length - 1]) >= 0.002) {
        p.push(...pt);
        this.values += 2;
      }
      if (inside && p.length < STROKE_VALUES && this.values < TOTAL_VALUES) continue;
      flush(); // Rand, volle Länge oder volles Blatt: Strich hier enden lassen, nicht am Rand entlangziehen
      this.live = null;
      if (inside && !this.full()) {
        this.begin(pt);
        from = 2;
      }
    }
    flush();
  }

  /** Radierer auf der Figur: getroffene Striche samt ihrem Sticker (gleiches s) verschwinden ganz. */
  wipe([x, y]) {
    const hit = this.strokes.filter((s) => hits(s, x, y, this.radius));
    if (!hit.length) return;
    if (!this.wiped) this.remember();
    this.wiped = true;
    const groups = new Set(hit.map((s) => s.s).filter(Boolean));
    this.sheet.strokes = this.strokes.filter((s) => !hit.includes(s) && !groups.has(s.s));
    this.redraw();
  }

  up(e) {
    if (e.pointerId === this.active) this.finish();
  }

  finish() {
    if (this.active === null) return;
    this.active = null;
    this.live = null;
    if (!this.radius || this.wiped) this.o.onChange?.();
  }

  /** Mehrere Striche als ein Schritt (ein „Rückgängig“ entfernt alle). */
  add(list) {
    if (!list.length) return;
    this.remember();
    this.strokes.push(...list);
    this.redraw();
    this.o.onChange?.();
  }

  undo() {
    this.finish();
    const last = this.sheet.past.pop();
    // Schon beim Öffnen vorhandene Striche haben keinen Schritt: einzeln von hinten zurücknehmen
    this.sheet.strokes = last ?? this.strokes.slice(0, -1);
    this.redraw();
    this.o.onChange?.();
  }

  clear() {
    this.finish();
    if (!this.strokes.length) return;
    this.remember();
    this.sheet.strokes = [];
    this.redraw();
    this.o.onChange?.();
  }

  destroy() {
    this.ro.disconnect();
  }
}

const clamp = (pt) => pt.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000);
