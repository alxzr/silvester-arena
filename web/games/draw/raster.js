// Malen & Raten – Füllen (Flood-Fill) ohne Pixel aus dem Canvas zu lesen.
//
// Das Ergebnis muss auf Handy und TV exakt gleich sein, obwohl beide unterschiedlich groß und mit
// verschiedenen Browsern (Kantenglättung!) malen. Deshalb wird die Füllfläche nicht aus den
// gemalten Pixeln bestimmt, sondern aus den Strichdaten auf einem festen Raster (GRID × GRID):
// Striche werden als „Kapseln“ (Linie mit Radius) eingetragen – nur mit +, −, ×, / und Vergleichen,
// also bitgenau gleich in jeder JS-Engine. Eine Füll-Operation {k:'f', c, x, y} wird so als
// Operation übertragen, und beide Seiten errechnen dieselbe Maske.

/** Rasterauflösung (Zellen je Seite). 400 → am TV ≈ 2 px je Zelle. */
export const GRID = 400;
/** Radierer-Markierung (statt einer Farbe). */
export const RUBBER = 'rubber';
/** Zuschlag (in Zellen) auf den Strichradius: schließt winzige Lücken, damit nicht alles ausläuft. */
const PAD = 0.45;
const MIN_R = 0.75;

export const isFill = (op) => op?.k === 'f';

/** Zelle zu einer normierten Koordinate. */
export const cellOf = (v, n = GRID) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));

export class InkGrid {
  constructor(n = GRID) {
    this.n = n;
    this.ink = new Uint8Array(n * n);
    /** pro Operation (Index): wie viele Werte von p schon eingetragen sind */
    this.done = [];
    this.ops = [];
    /** Füllmasken je Operation (nur für Füll-Operationen) */
    this.masks = new WeakMap();
  }

  /**
   * Bringt das Raster auf den Stand von `ops` (inkrementell, solange nur angehängt wurde).
   * Füll-Operationen bekommen dabei ihre Maske – berechnet auf dem Stand direkt davor.
   */
  sync(ops) {
    let same = ops.length >= this.ops.length;
    for (let i = 0; same && i < this.ops.length; i++) if (ops[i] !== this.ops[i]) same = false;
    // Ein bereits eingetragener Strich darf nur noch wachsen, wenn er der letzte ist
    if (same) for (let i = 0; i < this.ops.length - 1; i++) if (!isFill(ops[i]) && ops[i].p.length !== this.done[i]) same = false;
    if (!same) {
      this.ink.fill(0);
      this.ops = [];
      this.done = [];
    }
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const from = i < this.ops.length ? this.done[i] : 0;
      if (isFill(op)) {
        if (from === 0 && !this.masks.has(op)) this.masks.set(op, this.fillMask(op.x, op.y));
        this.done[i] = 1;
      } else {
        this.addStroke(op, from);
        this.done[i] = op.p.length;
      }
      this.ops[i] = op;
    }
    this.ops.length = ops.length;
    this.done.length = ops.length;
  }

  /** Maske einer Füll-Operation (nach sync). null = Klick lag auf einem Strich. */
  maskOf(op) {
    return this.masks.get(op) ?? null;
  }

  /** Trägt Strichsegmente ab Wert-Index `from` ein (Radierer löscht Tinte). */
  addStroke(s, from = 0) {
    const p = s.p;
    const n = p.length >> 1;
    // Nichts Neues: nicht erneut stempeln – sonst überschreibt ein alter Strich spätere Striche
    // (Radierer-Ende stanzt ein Loch in neue Tinte) und das Handy rechnet anders als der TV
    if (!n || from >= 2 * n) return;
    const rubber = s.c === RUBBER;
    const r = rubber ? Math.max(MIN_R, (s.w * this.n) / 2) : Math.max(MIN_R, (s.w * this.n) / 2 + PAD);
    const first = Math.max(0, (from >> 1) - 1);
    if (n === 1) {
      this.capsule(p[2 * (n - 1)], p[2 * (n - 1) + 1], p[2 * (n - 1)], p[2 * (n - 1) + 1], r, rubber ? 0 : 1);
      return;
    }
    for (let i = first; i < n - 1; i++) this.capsule(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3], r, rubber ? 0 : 1);
  }

  /** Alle Zellen, deren Mittelpunkt höchstens r Zellen von der Strecke a–b entfernt liegt. */
  capsule(ax, ay, bx, by, r, value) {
    const N = this.n;
    const x0 = ax * N;
    const y0 = ay * N;
    const dx = bx * N - x0;
    const dy = by * N - y0;
    const len2 = dx * dx + dy * dy;
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(Math.min(x0, x0 + dx) - r));
    const maxX = Math.min(N - 1, Math.ceil(Math.max(x0, x0 + dx) + r));
    const minY = Math.max(0, Math.floor(Math.min(y0, y0 + dy) - r));
    const maxY = Math.min(N - 1, Math.ceil(Math.max(y0, y0 + dy) + r));
    for (let cy = minY; cy <= maxY; cy++) {
      const py = cy + 0.5 - y0;
      for (let cx = minX; cx <= maxX; cx++) {
        const px = cx + 0.5 - x0;
        let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const ex = px - t * dx;
        const ey = py - t * dy;
        if (ex * ex + ey * ey <= r2) this.ink[cy * N + cx] = value;
      }
    }
  }

  /**
   * Startzelle: liegt der Tipp auf einem Strich, die nächste freie Zelle in kleinem Umkreis
   * (feste Suchreihenfolge → überall dieselbe). null, wenn rundherum nur Tinte ist.
   */
  seed(x, y) {
    const N = this.n;
    const sx = cellOf(x, N);
    const sy = cellOf(y, N);
    if (!this.ink[sy * N + sx]) return sy * N + sx;
    for (let d = 1; d <= 4; d++) {
      for (let oy = -d; oy <= d; oy++) {
        for (let ox = -d; ox <= d; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== d) continue;
          const cx = sx + ox;
          const cy = sy + oy;
          if (cx < 0 || cy < 0 || cx >= N || cy >= N) continue;
          if (!this.ink[cy * N + cx]) return cy * N + cx;
        }
      }
    }
    return null;
  }

  /** Zusammenhängende tintenfreie Fläche (4er-Nachbarschaft) als Maske, oder null. */
  fillMask(x, y) {
    const N = this.n;
    const start = this.seed(x, y);
    if (start === null) return null;
    const mask = new Uint8Array(N * N);
    const stack = new Int32Array(N * N);
    let top = 0;
    stack[top++] = start;
    mask[start] = 1;
    let count = 0;
    while (top) {
      const i = stack[--top];
      count++;
      const cx = i % N;
      const push = (j) => {
        if (!mask[j] && !this.ink[j]) {
          mask[j] = 1;
          stack[top++] = j;
        }
      };
      if (cx > 0) push(i - 1);
      if (cx < N - 1) push(i + 1);
      if (i >= N) push(i - N);
      if (i < N * N - N) push(i + N);
    }
    return { mask, count, n: N };
  }

  /** Ist an dieser Stelle Tinte? (für das Handy: Füllen auf einem Strich ist ein Fehlgriff) */
  canFill(x, y) {
    return this.seed(x, y) !== null;
  }
}

/** Maske um eine Zelle erweitern – so schiebt sich die Farbe unter den Rand des Strichs (keine Lücke). */
export function dilate({ mask, n }) {
  const out = new Uint8Array(mask);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue;
    const x = i % n;
    if ((x > 0 && mask[i - 1]) || (x < n - 1 && mask[i + 1]) || (i >= n && mask[i - n]) || (i < n * n - n && mask[i + n])) out[i] = 1;
  }
  return out;
}

/** Prüfsumme einer Maske (für Tests: TV und Handy rechnen bitgleich). */
export function maskHash(m) {
  if (!m) return 'null';
  let h = 2166136261;
  for (let i = 0; i < m.mask.length; i++) if (m.mask[i]) h = Math.imul(h ^ i, 16777619);
  return `${m.count}:${(h >>> 0).toString(16)}`;
}
