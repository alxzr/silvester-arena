// Zahlen und Ausrufe im Spiel („+3“, „Kombo ×4“, „Ladehemmung!“) als Aufkleber über dem 3D-Bild. Alle Texte stehen vor dem
// Start fertig auf einem Bogen im Grafikspeicher: Im Spiel wird nichts gemalt, nichts hochgeladen und kein Element angelegt.
// Weiß gemalt und je Stück eingefärbt – die Tuschekontur bleibt dabei dunkel, eine „+1“ reicht also für alle Spieler.
import * as T from '../../../vendor/three.module.min.js';
import { makePopText } from '../../kit/bits.js';
import { popTexts, JAM_TEXT } from '../render.js';

const SHEET = 1024;
const MAX = 40;
const SPARE = 2; // Plätze für Texte, mit denen niemand gerechnet hat (Kombo ×25)
const SPARE_W = 420;

const rgbs = new Map();
/** Farbe → [r, g, b] wie auf einer 2D-Leinwand (ohne Umrechnung in lineares Licht). */
function plain(color) {
  let c = rgbs.get(color);
  if (!c) rgbs.set(color, (c = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)));
  return c;
}

export class Texts {
  /** @param {{w:number, h:number, top:number, scale:number}} o Bühne in px, Höhe über y = 0, Bild-px je Bühnen-px */
  constructor({ w, h, top, scale }) {
    this.k = Math.min(1, Math.max(0.5, scale * 1.2));
    this.cells = new Map();
    this.canvas = Object.assign(document.createElement('canvas'), { width: SHEET, height: SHEET });
    this.g = this.canvas.getContext('2d');
    this.map = new T.CanvasTexture(this.canvas);
    Object.assign(this.map, { flipY: false, generateMipmaps: false, minFilter: T.LinearFilter, premultiplyAlpha: true });
    [this.x, this.y, this.row] = [0, 0, 0];
    const g = (this.geometry = new T.InstancedBufferGeometry());
    g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    for (const name of ['box', 'part', 'tint']) g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(T.DynamicDrawUsage));
    this.box = g.attributes.box.array;
    this.part = g.attributes.part.array;
    this.tint = g.attributes.tint.array;
    this.material = new T.ShaderMaterial({
      transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: T.DoubleSide,
      uniforms: { sheet: { value: this.map }, stage: { value: new T.Vector3(w, h, top) } },
      vertexShader: `attribute vec4 box; attribute vec4 part; attribute vec4 tint; uniform vec3 stage; varying vec2 at; varying vec4 color;
        void main() {
          at = part.xy + part.zw * position.xy; color = tint;
          vec2 p = box.xy + box.zw * position.xy;
          gl_Position = vec4(p.x / stage.x * 2.0 - 1.0, 1.0 - (p.y + stage.z) / stage.y * 2.0, 0.0, 1.0);
        }`,
      fragmentShader: 'uniform sampler2D sheet; varying vec2 at; varying vec4 color; void main() { vec4 t = texture2D(sheet, at); gl_FragColor = vec4(t.rgb * color.rgb, t.a) * color.a; }',
    });
    this.mesh = new T.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.n = 0;
  }

  /** Alle Texte malen, die im Spiel vorkommen können. */
  *paint() {
    let i = 0;
    for (const [text, size] of popTexts()) {
      this.add(text, size, null);
      if (++i % 4 === 0) yield;
    }
    this.add(JAM_TEXT, 30, '#E8473F');
    const h = Math.ceil(110 * this.k);
    this.spare = Array.from({ length: SPARE }, () => this.reserve(Math.ceil(SPARE_W * this.k), h));
    this.turn = 0;
    this.map.needsUpdate = true;
  }

  reserve(w, h) {
    if (this.x + w > SHEET) {
      this.y += this.row + 2;
      this.x = this.row = 0;
    }
    if (this.y + h > SHEET) return null;
    const at = { x: this.x, y: this.y, w, h };
    this.x += w + 2;
    this.row = Math.max(this.row, h);
    return at;
  }

  add(text, size, plate) {
    const s = makePopText(text, plate ? '#FFF4DC' : '#ffffff', size, this.k, { plate });
    const at = this.reserve(s.c.width, s.c.height);
    if (!at) return null;
    this.g.drawImage(s.c, at.x, at.y);
    return this.remember(text, size, s, at);
  }

  remember(text, size, s, at) {
    const cell = { size, w: s.w, h: s.h, u: at.x / SHEET, v: at.y / SHEET, uw: at.w / SHEET, vh: at.h / SHEET, text };
    this.cells.set(text, cell);
    return cell;
  }

  /** Aufkleber wie Fx.textSprite: gleiche Maße w/h wie der 2D-Text. */
  sprite(text, color, size, plate) {
    const cell = this.cells.get(text) ?? this.improvise(text, size);
    const k = size / cell.size;
    return { cell, w: cell.w * k, h: cell.h * k, color: plate ? '#ffffff' : color };
  }

  /** Unerwarteter Text: nur sein kleines Feld auf den Bogen im Grafikspeicher nachreichen. */
  improvise(text, size) {
    const spot = this.spare[this.turn++ % SPARE];
    const s = makePopText(text, '#ffffff', size, Math.min(this.k, (SPARE_W * this.k) / (size * (text.length * 0.62 + 1))));
    for (const [key, c] of this.cells) if (c.u === spot.x / SHEET && c.v === spot.y / SHEET) this.cells.delete(key);
    const c = Object.assign(document.createElement('canvas'), { width: spot.w, height: spot.h });
    c.getContext('2d').drawImage(s.c, 0, 0);
    this.patch = { spot, image: c };
    return this.remember(text, size, s, { x: spot.x, y: spot.y, w: s.c.width, h: s.c.height });
  }

  clear() {
    this.n = 0;
  }

  /** Mitte (x, y) in Spielfeld-px. */
  put(sprite, x, y, s = 1, alpha = 1) {
    if (this.n >= MAX) return;
    const i = this.n++ * 4;
    const { cell } = sprite;
    const { box, part, tint } = this;
    const c = plain(sprite.color);
    box[i] = x - (sprite.w * s) / 2;
    box[i + 1] = y - (sprite.h * s) / 2;
    box[i + 2] = sprite.w * s;
    box[i + 3] = sprite.h * s;
    part[i] = cell.u;
    part[i + 1] = cell.v;
    part[i + 2] = cell.uw;
    part[i + 3] = cell.vh;
    tint[i] = c[0];
    tint[i + 1] = c[1];
    tint[i + 2] = c[2];
    tint[i + 3] = alpha;
  }

  show(renderer) {
    if (this.patch) {
      const { spot, image } = this.patch;
      this.patch = null;
      const t = new T.CanvasTexture(image);
      renderer.copyTextureToTexture(new T.Vector2(spot.x, spot.y), t, this.map);
      t.dispose();
    }
    this.mesh.visible = this.n > 0;
    this.geometry.instanceCount = this.n;
    if (!this.n) return;
    for (const name of ['box', 'part', 'tint']) this.geometry.attributes[name].needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.map.dispose();
    this.canvas.width = this.canvas.height = 1;
  }
}
