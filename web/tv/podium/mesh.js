// Netze aus Pappe: alles, was sich gemeinsam bewegt, wird ein einziges Netz mit Eckfarben (ein Zeichenaufruf).
// Alle teilen sich ein Bild (paint.js) und ein Material; uv sind Pixel in diesem Bild.
import * as T from '../../vendor/three.module.min.js';
import { EDGE, KRAFT, PAPER, SHEET } from './paint.js';

const known = new Map();
/** Farbe → [r, g, b] in linearem Licht; k hellt auf oder dunkelt ab. */
export function rgb(color, k = 1) {
  let c = known.get(color);
  if (!c) known.set(color, (c = new T.Color(color).toArray()));
  return k === 1 ? c : c.map((v) => v * k);
}

const a = new T.Vector3();
const b = new T.Vector3();
const c = new T.Vector3();

export class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.at = new T.Matrix4(); // Lage der folgenden Teile
  }

  /** Teile, die fn() anlegt, verschieben und drehen. */
  place(x, y, z, [rx, ry, rz], fn) {
    const old = this.at;
    this.at = old.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z));
    fn();
    this.at = old;
    return this;
  }

  /** Dreieck gegen den Uhrzeigersinn, von vorn gesehen. */
  tri(p, q, r, uv, color) {
    a.fromArray(p).applyMatrix4(this.at);
    b.fromArray(q).applyMatrix4(this.at);
    c.fromArray(r).applyMatrix4(this.at);
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    b.sub(a);
    c.sub(a);
    b.cross(c).normalize();
    for (let i = 0; i < 3; i++) {
      this.nor.push(b.x, b.y, b.z);
      this.uv.push(uv[i][0] / SHEET, 1 - uv[i][1] / SHEET);
      this.col.push(...color);
    }
  }

  /** Viereck: unten links, unten rechts, oben rechts, oben links. cell: [x, y, b, h] im gemeinsamen Bild. */
  quad(p, q, r, s, cell, color) {
    const [x, y, w, h] = cell;
    const [bl, br, tr, tl] = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]];
    this.tri(p, q, r, [bl, br, tr], color);
    this.tri(p, r, s, [bl, tr, tl], color);
    return this;
  }

  /** Quader, steht auf y; colors: { front, side, top } (fehlt eins, bleibt die Fläche weg). Vorder- und Seitenkante als Schnittkante: edge. */
  box(w, h, d, x, y, z, { front, side, top, cell = KRAFT, edge = null }) {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
    const cut = (len) => [0, EDGE[1], (len / h) * EDGE[3], EDGE[3]];
    if (front) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], edge ? cut(w) : cell, edge ?? front);
    if (side) {
      this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], edge ? cut(d) : cell, edge ?? side);
      this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], edge ? cut(d) : cell, edge ?? side);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], cell, side);
    }
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], cell, top);
    return this;
  }

  /**
   * Ausgeschnittene Pappe: Umriss (gegen den Uhrzeigersinn), Vorderseite bemalt, ringsum die Schnittkante.
   * @param {number[][]} poly @param {number} z Rückseite @param {number} thick Dicke
   * @param {{map?:(x:number,y:number)=>number[], front?:number[], back?:number[]|null, edge?:number[]}} o map: Stelle im gemeinsamen Bild
   */
  cutout(poly, z, thick, { map = null, front = rgb('#ffffff'), back = rgb('#ffffff'), edge = rgb('#ffffff') } = {}) {
    const box = map ? null : bounds(poly);
    const paper = (x, y) => [PAPER[0] + ((x - box[0]) / (box[2] - box[0])) * PAPER[2], PAPER[1] + ((y - box[1]) / (box[3] - box[1])) * PAPER[3]];
    const uv = map ?? paper;
    const z1 = z + thick;
    for (const [i, j, k] of T.ShapeUtils.triangulateShape(poly.map(([x, y]) => new T.Vector2(x, y)), [])) {
      const t = [poly[i], poly[j], poly[k]];
      this.tri(...t.map(([x, y]) => [x, y, z1]), t.map(([x, y]) => uv(x, y)), front);
      if (back) this.tri(...[t[0], t[2], t[1]].map(([x, y]) => [x, y, z]), t.map(() => [KRAFT[0] + 20, KRAFT[1] + 20]), back);
    }
    let run = 0;
    poly.forEach(([x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length];
      const len = (Math.hypot(u - x, v - y) / thick) * EDGE[3];
      const at = (l, k) => [l, EDGE[1] + k * EDGE[3]]; // die Wellen laufen ringsum weiter
      this.tri([x, y, z], [u, v, z], [u, v, z1], [at(run, 0), at(run + len, 0), at(run + len, 1)], edge);
      this.tri([x, y, z], [u, v, z1], [x, y, z1], [at(run, 0), at(run + len, 1), at(run, 1)], edge);
      run += len;
    });
    return this;
  }

  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

function bounds(poly) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
