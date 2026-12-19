// Malen & Raten – Zeichenfläche im Browser (TV und Handy gleich).
// Zwei Ebenen: unten die Füllungen, darüber die Tinte. So schieben sich Füllungen unter den Rand
// der Striche (keine Lücken), und der Radierer wirkt auf beide.
import { drawStroke, replaySchedule, replayPoints } from './shared.js';
import { InkGrid, dilate, isFill, GRID } from './raster.js';

const ERASE = { erase: true };

export class Painter {
  /**
   * @param {HTMLCanvasElement} fillCanvas  untere Ebene
   * @param {HTMLCanvasElement} inkCanvas   obere Ebene
   */
  constructor(fillCanvas, inkCanvas) {
    this.fc = fillCanvas;
    this.ic = inkCanvas;
    this.fg = fillCanvas.getContext('2d');
    this.ig = inkCanvas.getContext('2d');
    this.grid = new InkGrid(GRID);
    /** Füllbild (GRID × GRID, eingefärbt) je Füll-Operation */
    this.tiles = new WeakMap();
    this.ops = [];
  }

  get W() {
    return this.ic.width;
  }

  get H() {
    return this.ic.height;
  }

  /** Pixelgröße beider Ebenen setzen (zeichnet neu). */
  resize(w, h) {
    for (const c of [this.fc, this.ic]) {
      c.width = w;
      c.height = h;
    }
    this.redraw();
  }

  /** Neuer Stand (z. B. Resync vom TV). */
  load(ops) {
    this.ops = ops;
    this.redraw();
  }

  redraw() {
    this.fg.clearRect(0, 0, this.W, this.H);
    this.ig.clearRect(0, 0, this.W, this.H);
    for (const op of this.ops) this.paint(op, 0);
  }

  /** Operation (ganz oder ab Wert-Index `from`) auf die Ebenen malen. */
  paint(op, from = 0) {
    if (isFill(op)) {
      const tile = this.tileOf(op);
      if (!tile) return;
      this.fg.imageSmoothingEnabled = true;
      this.fg.drawImage(tile, 0, 0, this.W, this.H);
      return;
    }
    drawStroke(this.ig, op, this.W, this.H, from, ERASE);
    if (op.c === 'rubber') drawStroke(this.fg, op, this.W, this.H, from, ERASE);
  }

  /** Füllbild einer Operation (rechnet die Maske bei Bedarf auf dem Raster aus). */
  tileOf(op) {
    if (this.tiles.has(op)) return this.tiles.get(op);
    const upto = this.ops.indexOf(op);
    this.grid.sync(upto >= 0 ? this.ops.slice(0, upto + 1) : [...this.ops, op]);
    const m = this.grid.maskOf(op);
    let tile = null;
    if (m) {
      tile = document.createElement('canvas');
      tile.width = m.n;
      tile.height = m.n;
      const tg = tile.getContext('2d');
      const img = tg.createImageData(m.n, m.n);
      const [r, g, b] = rgb(op.c);
      const mask = dilate(m);
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const k = i * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
      tg.putImageData(img, 0, 0);
    }
    this.tiles.set(op, tile);
    return tile;
  }

  /** Lässt sich an dieser Stelle füllen? (nicht direkt auf dickem Strich) */
  canFill(x, y) {
    this.grid.sync(this.ops);
    return this.grid.canFill(x, y);
  }

  /** Neue Operation anhängen und malen. */
  push(op) {
    this.ops.push(op);
    this.paint(op, 0);
  }

  /** Letzter Strich ist ab Wert-Index `from` gewachsen. */
  extend(from) {
    const op = this.ops[this.ops.length - 1];
    if (op && !isFill(op)) this.paint(op, from);
  }

  pop() {
    this.ops.pop();
    this.redraw();
  }

  clear() {
    this.ops.length = 0;
    this.redraw();
  }

  /** Beide Ebenen auf hellem Papier zusammengesetzt (für die Galerie). */
  snapshot(size = 480) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = Math.round((size * this.H) / this.W);
    const g = c.getContext('2d');
    g.fillStyle = '#fff9ee';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(this.fc, 0, 0, c.width, c.height);
    g.drawImage(this.ic, 0, 0, c.width, c.height);
    return c;
  }

  /**
   * Zeitraffer: liefert step(t) – malt bis zum Zeitpunkt t (ms) weiter. Fertig → true.
   * Die Füllbilder werden vorab berechnet, damit kein Bild ruckelt.
   */
  replay(total = 3500) {
    const ops = this.ops;
    for (const op of ops) if (isFill(op)) this.tileOf(op);
    const plan = replaySchedule(ops, total);
    const drawn = ops.map(() => 0);
    this.fg.clearRect(0, 0, this.W, this.H);
    this.ig.clearRect(0, 0, this.W, this.H);
    let next = 0;
    return (t) => {
      for (let i = next; i < ops.length; i++) {
        if (t < plan[i].start) break;
        const op = ops[i];
        if (isFill(op)) {
          if (!drawn[i]) this.paint(op);
          drawn[i] = 1;
        } else {
          const n = replayPoints(op, plan[i], t);
          if (n > drawn[i]) {
            drawStroke(this.ig, { ...op, p: op.p.slice(0, n * 2) }, this.W, this.H, drawn[i] * 2, ERASE);
            if (op.c === 'rubber') drawStroke(this.fg, { ...op, p: op.p.slice(0, n * 2) }, this.W, this.H, drawn[i] * 2, ERASE);
            drawn[i] = n;
          }
          if (n < op.p.length >> 1) break;
        }
        next = i + 1;
      }
      return next >= ops.length;
    };
  }
}

function rgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? [0, '1d', '1d', '24'];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}
