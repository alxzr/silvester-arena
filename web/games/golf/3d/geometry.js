// Netze für die 3D-Bahn: Feld (x, y) → Raum (x − 800, Höhe, y − 450).
import * as T from '../../../vendor/three.module.min.js';
import { offset } from './shapes.js';

export const X = (x) => x - 800;
export const Z = (y) => y - 450;

const probe = new T.Color();
const known = new Map(); // Farbnamen zu lesen ist teuer, und es sind immer dieselben
/** Farbe → [r, g, b] (linear). Zahlen-Dreier bleiben, wie sie sind; Werte über 1 leuchten. */
export function rgb(color) {
  if (Array.isArray(color)) return color;
  let c = known.get(color);
  if (!c) {
    probe.set(color);
    known.set(color, (c = [probe.r, probe.g, probe.b]));
  }
  return c;
}

/** Farbe a zu b mischen (k = 0 … 1). */
export function mix(a, b, k) {
  const p = rgb(a);
  const q = rgb(b);
  const f = Math.max(0, Math.min(1, k));
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
}

/** Sammelt Ecken und Dreiecke. */
export class Builder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.col = [];
    this.index = [];
  }

  get count() {
    return this.pos.length / 3;
  }

  vertex(x, y, z, u = 0, v = 0, color = null) {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    if (color) this.col.push(...color);
    return this.count - 1;
  }

  quad(a, b, c, d) {
    this.index.push(a, b, c, a, c, d);
  }

  /** Ebenes Vieleck mit Löchern (Feldkoordinaten); put(x, y) legt die Ecke an. */
  polygon(poly, holes, put) {
    const flat = [poly, ...holes].map((p) => p.map(([x, y]) => new T.Vector2(x, y)));
    const base = this.count;
    for (const p of [poly, ...holes]) for (const [x, y] of p) put(x, y);
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) this.index.push(base + a, base + c, base + b);
  }

  /** @param {number} colorSize 3 oder 4 (mit Deckkraft) */
  build(colorSize = 3) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new T.Float32BufferAttribute(this.col, colorSize));
    if (this.index.length) g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/** Bodenflächen schauen immer nach oben, egal wie herum die Dreiecke angelegt wurden. */
export function faceUp(g) {
  const p = g.attributes.position;
  const { array } = g.index;
  for (let i = 0; i < array.length; i += 3) {
    const [a, b, c] = [array[i], array[i + 1], array[i + 2]];
    const up = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
    if (up < 0) {
      array[i + 1] = c;
      array[i + 2] = b;
    }
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Mehrere Körper zu einem Netz mit Eckfarben verschmelzen (ein Zeichenaufruf statt vieler).
 * @param {[T.BufferGeometry, string|number[]|((x:number,y:number,z:number,ny:number)=>string|number[]), number?][]} parts
 *   dritter Wert: Glanz 0…1 (bis 0,6 Lack oder Glas, darüber Metall) – sichtbar nur mit lacquered()
 */
export function merge(parts) {
  const total = parts.reduce((n, [g]) => n + (g.index ?? g.attributes.position).count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  const gloss = parts.some(([, , shine]) => shine > 0) ? new Float32Array(total) : null;
  let o = 0;
  for (const [g, color, shine = 0] of parts) {
    const { position: { array: p }, normal: { array: n }, uv: u } = g.attributes;
    const index = g.index?.array;
    const count = index ? index.length : p.length / 3;
    const fixed = typeof color === 'function' ? null : rgb(color);
    for (let k = 0; k < count; k++, o++) {
      const i = index ? index[k] : k;
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
      pos[o * 3] = x;
      pos[o * 3 + 1] = y;
      pos[o * 3 + 2] = z;
      nor[o * 3] = n[i * 3];
      nor[o * 3 + 1] = n[i * 3 + 1];
      nor[o * 3 + 2] = n[i * 3 + 2];
      if (u) {
        uv[o * 2] = u.array[i * 2];
        uv[o * 2 + 1] = u.array[i * 2 + 1];
      }
      const c = fixed ?? rgb(color(x, y, z, n[i * 3 + 1]));
      col[o * 3] = c[0];
      col[o * 3 + 1] = c[1];
      col[o * 3 + 2] = c[2];
      if (gloss) gloss[o] = shine;
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  if (gloss) g.setAttribute('gloss', new T.BufferAttribute(gloss, 1));
  return g;
}

// ---------- Grundkörper (alle stehen auf y = 0, sofern nicht anders genannt) ----------
export const box = (w, h, d, x = 0, y = 0, z = 0) => new T.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
export const tube = (r0, r1, h, x = 0, y = 0, z = 0, n = 16) => new T.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
export const ball = (r, x = 0, y = 0, z = 0, w = 14, h = 10) => new T.SphereGeometry(r, w, h).translate(x, y, z);
/** Ellipsoid um (x, y, z). */
export const blob = (rx, ry, rz, x = 0, y = 0, z = 0, w = 10, h = 6) => new T.SphereGeometry(1, w, h).scale(rx, ry, rz).translate(x, y, z);
/** Drehkörper. Profil [[Radius, Höhe], …] von unten nach oben – umgekehrt zeigen die Normalen nach innen (Schattenstreifen). */
export const lathe = (profile, n = 28) => new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), n);
export const flatRing = (r0, r1, n = 40) => new T.RingGeometry(r0, r1, n).rotateX(-Math.PI / 2);
export const flatDisc = (r, n = 32) => new T.CircleGeometry(r, n).rotateX(-Math.PI / 2);

/** Balken mit runden Enden wie in der Physik: Länge len zwischen den Mittelpunkten, Halbdicke r, liegt längs x. */
export function capsule(len, r, h, { round = r, bevel = 1.5 } = {}) {
  const hx = len / 2 + r;
  const s = new T.Shape();
  const k = Math.min(round, r) - bevel;
  const x = hx - bevel;
  const y = r - bevel;
  s.moveTo(-x + k, -y);
  s.lineTo(x - k, -y);
  s.absarc(x - k, -y + k, k, -Math.PI / 2, 0, false);
  s.lineTo(x, y - k);
  s.absarc(x - k, y - k, k, 0, Math.PI / 2, false);
  s.lineTo(-x + k, y);
  s.absarc(-x + k, y - k, k, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + k);
  s.absarc(-x + k, -y + k, k, Math.PI, Math.PI * 1.5, false);
  const g = new T.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 5 });
  return g.rotateX(-Math.PI / 2).translate(0, bevel, 0);
}

/** Fünfzackiger Stern, liegend. */
export function starGeometry(r, depth, inner = 0.45) {
  const s = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const q = (i % 2 ? inner : 1) * r;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
  }
  return new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.6, bevelSize: 2, bevelSegments: 1 }).rotateX(-Math.PI / 2);
}

/**
 * Profil [[Abstand nach außen, Höhe], …] entlang eines geschlossenen Umrisses ziehen.
 * @param {(x:number, y:number)=>number} height Bodenhöhe
 * @param {{step?:number, skip?:(a:number[], b:number[])=>boolean}} [o] step: Teilung (für Rampen), skip: Kante weglassen
 */
export function sweep(out, poly, profile, height, { step = Infinity, skip = null } = {}) {
  const rings = profile.map(([d]) => offset(poly, d));
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    if (skip?.(poly[i], poly[j])) continue;
    const l = Math.hypot(poly[j][0] - poly[i][0], poly[j][1] - poly[i][1]);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < profile.length - 1; k++) {
      const put = (m, t) => {
        const x = rings[m][i][0] + (rings[m][j][0] - rings[m][i][0]) * t;
        const y = rings[m][i][1] + (rings[m][j][1] - rings[m][i][1]) * t;
        return out.vertex(X(x), height(x, y) + profile[m][1], Z(y), (t * l) / 420 + i * 0.37, m / 5 + i * 0.13);
      };
      for (let q = 0; q < n; q++) out.quad(put(k, q / n), put(k, (q + 1) / n), put(k + 1, (q + 1) / n), put(k + 1, q / n));
    }
  }
}

/** Länglicher Schneewulst mit unregelmäßigem Rand; place(längs, quer, hoch) → [x, y, z]. */
export function snowLump(out, length, width, height, rnd, place) {
  const n = Math.max(4, Math.round(length / 14));
  const m = 6;
  const base = out.count;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const e = Math.pow(Math.max(0, Math.sin(Math.PI * f)), 0.34);
    const j = 0.82 + rnd() * 0.3;
    for (let k = 0; k <= m; k++) {
      const a = (k / m) * Math.PI;
      const [x, y, z] = place((f - 0.5) * length, -Math.cos(a) * (width / 2) * (0.35 + 0.65 * e) * (0.9 + rnd() * 0.16), Math.sin(a) * height * e * j);
      out.vertex(x, y, z);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) {
      const a = base + i * (m + 1) + k;
      out.quad(a, a + 1, a + m + 2, a + m + 1);
    }
  }
}

/**
 * Streifen mit fester Kapazität (Spur, Pfeil, Schneerille): die Ecken werden im selben Puffer überschrieben,
 * statt jedes Bild neue Geometrien anzulegen.
 */
export class Strip {
  constructor(quads, material, order) {
    const g = new T.BufferGeometry();
    this.capacity = quads;
    this.pos = new T.BufferAttribute(new Float32Array(quads * 12), 3).setUsage(T.DynamicDrawUsage);
    this.col = new T.BufferAttribute(new Float32Array(quads * 16), 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    const index = [];
    for (let i = 0; i < quads; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setIndex(index);
    this.mesh = new T.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.reset();
    this.flush();
  }

  reset() {
    this.quads = 0;
  }

  /** Vier Ecken [x, y, z] mit je einer Farbe [r, g, b, a] (eine Farbe für alle genügt). */
  quad(a, b, c, d, ca, cb = ca, cc = ca, cd = cb) {
    if (this.quads >= this.capacity) return;
    const i = this.quads++ * 4;
    [[a, ca], [b, cb], [c, cc], [d, cd]].forEach(([p, q], k) => {
      this.pos.setXYZ(i + k, p[0], p[1], p[2]);
      this.col.setXYZW(i + k, q[0], q[1], q[2], q[3]);
    });
  }

  flush() {
    this.mesh.geometry.setDrawRange(0, this.quads * 6);
    this.mesh.visible = this.quads > 0;
    if (!this.quads) return;
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }
}
