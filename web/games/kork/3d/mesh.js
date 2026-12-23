// Netze: Alles, was sich gemeinsam bewegt, wird ein einziges Netz mit Eckfarben (ein Zeichenaufruf). Alle teilen sich ein
// Bild (print.js). Die Tuschekontur steckt als umgestülpte, etwas größere Hülle gleich mit im Netz.
import * as T from '../../../vendor/three.module.min.js';
import { EDGE, PAPER, SHEET, WHITE } from './print.js';

export const INK = '#1B1630';
/** Glanz −1: Fläche leuchtet selbst (kein Licht, kein Schatten, kein Saum). */
export const SELF = -1;

const colors = new Map();
/** Farbe → [r, g, b] in linearem Licht; k hellt auf oder dunkelt ab. */
export function rgb(color, k = 1) {
  let c = colors.get(color);
  if (!c) colors.set(color, (c = new T.Color(color).toArray()));
  return k === 1 ? c : c.map((v) => v * k);
}

const NONE = new T.Matrix4();
/** Lage aus Verschiebung, Drehung und Größe. */
export function at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  const size = Array.isArray(s) ? new T.Vector3(...s) : new T.Vector3(s, s, s);
  return new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'ZYX')), size);
}

const cell = (v) => Math.round(v * 8) + 20000;
const WHITE_PX = [WHITE[0] * SHEET, (1 - WHITE[1]) * SHEET];

export class Mesh {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.shine = [];
    this.frame = NONE;
  }

  /** Teile aus fn() gemeinsam verschieben und drehen. */
  within(m, fn) {
    const old = this.frame;
    this.frame = old.clone().multiply(m);
    fn();
    this.frame = old;
    return this;
  }

  /**
   * Körper aus three.js dazunehmen.
   * @param {T.BufferGeometry} g @param {string|((x:number,y:number,z:number)=>string)} color
   * @param {{m?:T.Matrix4, shine?:number, light?:number, print?:number[], rim?:number, flat?:number[]}} o rim: Breite der
   *   Tuschekontur, rimColor: ihre Farbe
   */
  add(g, color, { m = NONE, shine = 0, light = 1, print = null, rim = 0, rimColor = INK } = {}) {
    const q = g.index ? g.toNonIndexed() : g;
    const { position: p, normal: n, uv: u } = q.attributes;
    const M = this.frame.clone().multiply(m);
    const N = new T.Matrix3().getNormalMatrix(M);
    const v = new T.Vector3();
    const start = this.pos.length;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const c = rgb(typeof color === 'function' ? color(v.x, v.y, v.z) : color);
      v.applyMatrix4(M);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(N).normalize();
      this.nor.push(v.x, v.y, v.z);
      if (print && u) this.uv.push((print[0] + u.getX(i) * print[2]) / SHEET, 1 - (print[1] + (1 - u.getY(i)) * print[3]) / SHEET);
      else this.uv.push(WHITE[0], WHITE[1]);
      this.col.push(c[0] * light, c[1] * light, c[2] * light);
      this.shine.push(shine);
    }
    if (rim) this.shell(start, this.pos.length, rim, rgb(rimColor));
    return this;
  }

  /** Umgestülpte Hülle um die Ecken von a bis b: Man sieht nur ihren Rand, das ist die Kontur. */
  shell(a, b, w, ink) {
    const { pos, nor } = this;
    const sums = new Map(); // Ecken am selben Ort teilen sich eine Richtung, sonst risse die Hülle auf
    const key = (i) => (cell(pos[i]) * 40009 + cell(pos[i + 1])) * 40009 + cell(pos[i + 2]);
    for (let i = a; i < b; i += 3) {
      const k = key(i);
      const s = sums.get(k);
      if (s) {
        s[0] += nor[i];
        s[1] += nor[i + 1];
        s[2] += nor[i + 2];
      } else sums.set(k, [nor[i], nor[i + 1], nor[i + 2]]);
    }
    for (let i = a; i < b; i += 9) {
      for (let c = 0; c < 3; c++) {
        const o = i + (c ? 9 - c * 3 : 0); // Ecken 0, 2, 1
        const s = sums.get(key(o));
        const k = w / (Math.hypot(s[0], s[1], s[2]) || 1);
        pos.push(pos[o] + s[0] * k, pos[o + 1] + s[1] * k, pos[o + 2] + s[2] * k);
        nor.push(0, 0, 1);
        this.uv.push(WHITE[0], WHITE[1]);
        this.col.push(ink[0], ink[1], ink[2]);
        this.shine.push(SELF);
      }
    }
  }

  tri(p, q, r, uv, c, shine = 0) {
    const a = new T.Vector3(...p).applyMatrix4(this.frame);
    const b = new T.Vector3(...q).applyMatrix4(this.frame);
    const d = new T.Vector3(...r).applyMatrix4(this.frame);
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
    b.sub(a);
    d.sub(a);
    b.cross(d).normalize();
    for (let i = 0; i < 3; i++) {
      this.nor.push(b.x, b.y, b.z);
      this.uv.push(uv[i][0] / SHEET, 1 - uv[i][1] / SHEET);
      this.col.push(c[0], c[1], c[2]);
      this.shine.push(shine);
    }
  }

  /** Viereck: unten links, unten rechts, oben rechts, oben links. print: [x, y, b, h] im gemeinsamen Bild. */
  quad(p, q, r, s, color, { print = PAPER, light = 1, shine = 0 } = {}) {
    const [x, y, w, h] = print;
    const c = rgb(color, light);
    this.tri(p, q, r, [[x, y + h], [x + w, y + h], [x + w, y]], c, shine);
    this.tri(p, r, s, [[x, y + h], [x + w, y], [x, y]], c, shine);
    return this;
  }

  /** Quader mit Druck auf allen sichtbaren Seiten (die Rückseite sieht nie jemand). */
  box(x0, x1, y0, y1, z0, z1, color, print = PAPER, k = [1, 0.8, 1.1]) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, { print, light: k[0] });
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, { print, light: k[1] });
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, { print, light: k[1] });
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, { print, light: k[2] });
    return this;
  }

  /** Ausgeschnittene Pappe (Umriss gegen den Uhrzeigersinn): bedruckte Vorderseite, ringsum Wellpappe, dahinter ein Tuscherand. */
  cut(poly, z, thick, color, { light = 1, rim = 3, edge = '#ffffff', edgeLight = 1, print = PAPER } = {}) {
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const uv = ([x, y]) => [print[0] + ((x - x0) / (x1 - x0)) * print[2], print[1] + (1 - (y - y0) / (y1 - y0)) * print[3]];
    const c = rgb(color, light);
    const tris = T.ShapeUtils.triangulateShape(poly.map(([x, y]) => new T.Vector2(x, y)), []);
    for (const t of tris) {
      const p = t.map((i) => poly[i]);
      this.tri(...p.map(([x, y]) => [x, y, z + thick]), p.map(uv), c);
    }
    if (rim) {
      const outer = grow(poly, rim);
      for (const t of tris) this.tri(...t.map((i) => [...outer[i], z + thick - 1]), [WHITE_PX, WHITE_PX, WHITE_PX], rgb(INK), SELF);
    }
    let run = 0;
    const ec = rgb(edge, edgeLight);
    poly.forEach(([x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length];
      const len = (Math.hypot(u - x, v - y) / thick) * EDGE[3];
      const e = (l, k) => [l, EDGE[1] + k * EDGE[3]];
      this.tri([x, y, z], [u, v, z], [u, v, z + thick], [e(run, 0), e(run + len, 0), e(run + len, 1)], ec);
      this.tri([x, y, z], [u, v, z + thick], [x, y, z + thick], [e(run, 0), e(run + len, 1), e(run, 1)], ec);
      run += len;
    });
    return this;
  }

  done() {
    const g = new T.BufferGeometry();
    for (const [name, list, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3], ['shine', this.shine, 1]]) {
      g.setAttribute(name, new T.Float32BufferAttribute(list, size));
    }
    return g;
  }
}

/** Umriss um w nach außen rücken (Gehrung, an spitzen Ecken gekappt). */
export function grow(poly, w) {
  const n = poly.length;
  const out = (dx, dy) => {
    const l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  };
  return poly.map(([x, y], i) => {
    const [ax, ay] = poly[(i + n - 1) % n];
    const [bx, by] = poly[(i + 1) % n];
    const [a, b] = [out(x - ax, y - ay), out(bx - x, by - y)];
    const s = [a[0] + b[0], a[1] + b[1]];
    const k = Math.min(2.2, 2 / Math.max(0.1, s[0] * s[0] + s[1] * s[1]));
    return [x + s[0] * w * k, y + s[1] * w * k];
  });
}

/** Drehkörper um die y-Achse aus [Radius, Höhe]-Punkten, von unten nach oben. */
export const lathe = (points, seg = 24) => new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), seg);
/** Schlauch entlang von Punkten. */
export const tube = (points, r, seg = 12, round = 6) => new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), seg, r, round);

/** Viele gleiche Körper in einem Zeichenaufruf. Legt je Bild nichts an: put() schreibt nur in feste Felder. */
export class Swarm {
  constructor(geometry, material, max, { shadow = true } = {}) {
    const m = (this.mesh = new T.InstancedMesh(geometry, material, max));
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    m.instanceColor.setUsage(T.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = shadow;
    m.count = 0;
    this.max = max;
    this.n = 0;
    this.tinted = false;
  }

  clear() {
    this.n = 0;
  }

  /** Ein Stück mehr; sy/sz weglassen = gleichmäßig groß. */
  put(x, y, z, rx, ry, rz, sx, color = null, sy = sx, sz = sx) {
    if (this.n >= this.max) return;
    P.set(x, y, z);
    Q.setFromEuler(R.set(rx, ry, rz, 'ZYX'));
    S.set(sx, sy, sz);
    M.compose(P, Q, S).toArray(this.mesh.instanceMatrix.array, this.n * 16);
    if (color) {
      const c = rgb(color);
      const a = this.mesh.instanceColor.array;
      const i = this.n * 3;
      a[i] = c[0];
      a[i + 1] = c[1];
      a[i + 2] = c[2];
      this.tinted = true;
    }
    this.n++;
  }

  /** Dasselbe mit fertiger Lage (Teile, die an einem anderen Körper hängen). */
  putMatrix(m) {
    if (this.n < this.max) m.toArray(this.mesh.instanceMatrix.array, this.n++ * 16);
  }

  show() {
    const { mesh, n } = this;
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (this.tinted) mesh.instanceColor.needsUpdate = true;
  }
}
const P = new T.Vector3();
const Q = new T.Quaternion();
const R = new T.Euler();
const S = new T.Vector3();
const M = new T.Matrix4();
