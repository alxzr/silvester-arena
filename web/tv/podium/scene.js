// Die Papp-Bühne: Boden mit Schnittkante, Rückwand mit Papierfächern und Sternen, Kartons, Aufsteller, Konfetti.
// Bewegung ist eine reine Funktion der Zeit (plan.js): Jedes Bild lässt sich einzeln zeichnen, nichts läuft auseinander.
import * as T from '../../vendor/three.module.min.js';
import { Mesher, rgb } from './mesh.js';
import { EDGE, FRONT, PAPER, SHEET, circle, frontScale, paintEntry, paintSheet } from './paint.js';
import { BOX_D, BOX_W, CONFETTI, FIGURE, FLIGHT, HOP, LAND, SCALE, boxPose, cameraMove, crownPose, drumPose, joltPose, jumpPose, reactPose, sizes } from './plan.js';

export const FRONT_Z = BOX_D / 2; // Vorderseite der Kartons: hier ist eine Einheit ein Bühnen-px
const STAGE_FRONT = FRONT_Z + 175;
const WALL_Z = -430;
const FOV = 27;
const PITCH = 0.15;
const DROP = 1250; // Fallhöhe, beginnt über dem Bild
const WHITE = rgb('#ffffff');
const HEAD_Y = 104; // Kopfmitte über dem Fuß (Figurenmaß)
const THICK = 12; // Pappe der Figuren

const LOOKS = {
  season: { wall: '#1D2C66', ray: '#24377C', floor: '#4C66B4', apron: '#16224F', wing: '#A83732', halo: ['#EDF1FB', '#C6D2EC'], back: '#101a44', fans: [['#F2C14E', '#D9A232'], ['#DDE6F7', '#B4C3E4'], ['#D8514A', '#B23A36'], ['#F2C14E', '#FFF1CC']], bits: ['#F2C14E', '#FFF4DC', '#E8473F'] },
  neutral: { wall: '#2E2960', ray: '#3A3478', floor: '#7468B4', apron: '#1D1A3A', wing: '#2E8C86', halo: ['#FF9F5A', '#FFF1D2'], back: '#1f1b46', fans: [['#FFD23F', '#E8B524'], ['#FF9F5A', '#E87F38'], ['#3FBF9B', '#2C9C80'], ['#FF7E9E', '#E05F82']], bits: ['#FFD23F', '#FFF4DC', '#3FBF7F'] },
};

function seeded(n) {
  let s = n >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class PodiumScene {
  /**
   * @param {{order:{id:string,name:string,color:string,avatar:object,place:number,win:boolean,at:number}[], frame:object,
   *   winnerAt:number, drumAt?:number, drum?:number, season:boolean, solo:boolean, quality:object}} o
   *   frame: { cols: Spaltenmitten, base: Unterkante der Kartons, top, unit } in Bühnen-px
   */
  constructor(o) {
    Object.assign(this, o);
    this.look = LOOKS[o.season ? 'season' : 'neutral'];
    this.root = new T.Scene();
    this.root.background = new T.Color(this.look.wall);
    this.camera = new T.PerspectiveCamera(FOV, 16 / 9, 300, 6000);
    this.trash = [];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SHEET;
    this.sheet = canvas;
    const map = this.keep(new T.CanvasTexture(canvas));
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = T.RepeatWrapping;
    map.anisotropy = 4;
    this.map = map;
    this.mat = this.keep(new T.MeshLambertMaterial({ map, vertexColors: true }));
    this.lights();
  }

  keep(x) {
    this.trash.push(x);
    return x;
  }

  mesh(mesher, { cast = true, receive = true } = {}) {
    const m = new T.Mesh(this.keep(mesher.build()), this.mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }

  // ---------- Aufbau in Häppchen: dazwischen kommen Ton, Uhr und Übergang dran (view.js) ----------
  steps() {
    return [() => this.paint(), ...this.order.map((e, i) => () => this.paintEntry(e, i)), () => this.buildStage(), () => this.buildCast(), () => this.buildConfetti()];
  }

  lights() {
    const { season } = this;
    this.root.add(new T.HemisphereLight(season ? '#eaf0ff' : '#fff6ea', season ? '#8c86b8' : '#b89a90', 1.95));
    const d = (this.sun = new T.DirectionalLight(season ? '#fff0d6' : '#fff4e2', 2.75));
    d.castShadow = true;
    d.position.set(-620, 1010, 960);
    d.target.position.set(0, 150, 0);
    Object.assign(d.shadow.camera, { left: -1000, right: 1000, top: 760, bottom: -560, near: 200, far: 2800 });
    d.shadow.mapSize.set(this.quality.shadow, this.quality.shadow);
    d.shadow.bias = -0.0008;
    d.shadow.normalBias = 2;
    this.spot = new T.SpotLight('#ffd98a', 0, 0, 0.2, 0.35, 0); // geht für den Sieger an
    this.root.add(d, d.target, this.spot, this.spot.target);
  }

  paint() {
    const { figure, heights } = sizes(this.order, this.frame);
    this.figure = figure;
    this.heights = heights;
    this.cutouts = [];
    paintSheet(this.sheet.getContext('2d', { willReadFrequently: true }));
    this.map.needsUpdate = true;
  }

  // Je Figur ein Häppchen: Malen und Ausschneiden kosten auf schwachen Fernsehern spürbar Zeit
  paintEntry(e, i) {
    this.cutouts[i] = paintEntry(this.sheet.getContext('2d'), i, e, this.heights[i], { solo: this.solo, season: this.season });
    this.map.needsUpdate = true;
  }

  /** Bühnen-px (Spaltenmitte) → x in der Szene. */
  colX(i) {
    return (this.frame.cols[i] - this.centre) / this.frame.unit;
  }

  get centre() {
    const { cols } = this.frame;
    return (cols[0] + cols[cols.length - 1]) / 2;
  }

  buildStage() {
    const { look, frame } = this;
    const rnd = seeded(this.season ? 11 : 23);
    this.aim(1); // Deko richtet sich nach dem Endbild
    const m = new Mesher();
    const left = -this.centre / frame.unit;
    const right = (1920 - this.centre) / frame.unit;
    const W = 5600;
    // Rückwand mit Strahlen, die beim Sieger zusammenlaufen
    m.quad([-W / 2, -40, WALL_Z], [W / 2, -40, WALL_Z], [W / 2, 1500, WALL_Z], [-W / 2, 1500, WALL_Z], PAPER, rgb(look.wall));
    const wins = this.order.map((e, i) => (e.win ? this.colX(i) : null)).filter((x) => x !== null);
    this.winX = wins.reduce((a, b) => a + b, 0) / wins.length;
    const [cx, cy] = [this.winX, 330];
    for (let i = 0; i < 24; i += 2) {
      const [a, b] = [i, i + 1].map((k) => (k / 24) * Math.PI * 2 + 0.06);
      const far = (w) => [cx + Math.cos(w) * 1900, cy + Math.sin(w) * 1900, WALL_Z + 2];
      const near = (w) => [cx + Math.cos(w) * 60, cy + Math.sin(w) * 60, WALL_Z + 2];
      m.quad(near(a), far(a), far(b), near(b), PAPER, rgb(look.ray));
    }
    // Boden: eine dicke Platte Wellpappe, oben farbig beklebt, vorn die Schnittkante
    const [z0, z1] = [WALL_Z, STAGE_FRONT];
    m.quad([-W / 2, 0, z1], [W / 2, 0, z1], [W / 2, 0, z0], [-W / 2, 0, z0], PAPER, rgb(look.floor));
    const thick = 26;
    m.quad([-W / 2, -thick, z1], [W / 2, -thick, z1], [W / 2, 0, z1], [-W / 2, 0, z1], [0, EDGE[1], (W / thick) * EDGE[3], EDGE[3]], WHITE);
    m.quad([-W / 2, -900, z1 - 14], [W / 2, -900, z1 - 14], [W / 2, -thick, z1 - 14], [-W / 2, -thick, z1 - 14], PAPER, rgb(look.apron));
    // Vorhang aus gefalteter Pappe an beiden Seiten
    this.wing(m, left - 30, 1, rgb(look.wing));
    this.wing(m, right + 30, -1, rgb(look.wing));
    this.decorate(m, left, right, rnd);
    this.stage = this.mesh(m);
    this.root.add(this.stage);
    // Papierfächer: einer hinter jedem Sieger, geht mit seinem Karton auf; kleinere, wo Platz ist
    this.fans = [];
    const free = this.spots(seeded(this.season ? 11 : 23));
    const heads = this.order.map((e, i) => ({ e, i })).filter(({ e }) => e.win);
    for (const { i } of heads) this.addFan(...this.headPx(i), (heads.length > 1 ? 138 : 165) * frame.unit * this.figure, look.halo);
    free.filter((p) => p.fan).slice(0, 3).forEach((p, k) => this.addFan(p.x, p.y, p.r * 1.5, look.fans[k]));
  }

  addFan(px, py, r, colors) {
    const z = WALL_Z + 30;
    const [x, y] = this.onWall(px, py, z);
    const m = new Mesher();
    fan(m, Math.abs(this.onWall(px + r, py, z)[0] - x), colors);
    const mesh = this.mesh(m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = this.fans.length * 0.7;
    this.fans.push(mesh);
    this.root.add(mesh);
  }

  /** Kopfmitte im Endbild (Bühnen-px, ungefähr). */
  headPx(i) {
    const { frame, figure } = this;
    const y = this.heights[i] + 12 + HEAD_Y * SCALE[this.order[i].win ? 'win' : 'other'] * figure;
    return this.project(this.colX(i), y, 0).map((v, k) => (k ? Math.max(v, frame.top) : v));
  }

  /** Bühnen-px im Endbild → Punkt auf der Ebene z. */
  onWall(px, py, z) {
    const eye = this.camera.position;
    const v = new T.Vector3((px / 1920) * 2 - 1, 1 - (py / 1080) * 2, 0.5).unproject(this.camera).sub(eye);
    const k = (z - eye.z) / v.z;
    return [eye.x + v.x * k, eye.y + v.y * k];
  }

  /** Freie Stellen der Wand (Bühnen-px): nicht hinter Überschrift, Schildern, Köpfen oder dem Zettel rechts. */
  spots(rnd) {
    const { frame } = this;
    const right = frame.unit > 1 ? 1600 : 1300; // bis zum Vorhang bzw. zum Zettel
    const heads = this.order.map((e, i) => [...this.headPx(i), (e.win ? 215 : 135) * frame.unit * this.figure]);
    const low = Math.min(frame.top + 330, this.project(0, this.season ? 330 : 280, WALL_Z)[1]); // darunter stehen Stadt und Hügel
    const out = [];
    for (let x = frame.unit > 1 ? 310 : 60; x < right; x += 62) {
      for (let y = frame.top + 40; y < low; y += 34) {
        const p = { x: x + (rnd() - 0.5) * 20, y: y + (rnd() - 0.5) * 16, r: 34 + rnd() * 18 };
        const [w, h] = frame.unit > 1 ? [0, 0] : [390, 250]; // „Dieses Spiel“
        if (p.x - p.r < w && p.y - p.r < h) continue;
        if (frame.unit > 1 && p.x < 680 && p.y < 200) continue; // „Siegerehrung“
        if (heads.some(([a, b, r]) => Math.abs(p.x - a) < r * 0.75 + p.r && p.y > b - r - p.r * 0.6)) continue;
        out.push(p);
      }
    }
    const pick = [];
    while (out.length && pick.length < 9) { // jeweils die Stelle, die von allen bisherigen am weitesten weg ist
      const far = (p) => Math.min(400, ...pick.map((q) => Math.hypot(p.x - q.x, (p.y - q.y) * 1.4) - p.r - q.r));
      const best = out.reduce((a, b) => (far(b) > far(a) ? b : a));
      if (far(best) < 26) break;
      pick.push(best);
      out.splice(out.indexOf(best), 1);
    }
    pick.forEach((p, i) => { p.fan = i % 3 === 0; });
    return pick;
  }

  wing(m, x, side, color) {
    const n = 30;
    const w = this.frame.unit > 1 ? 190 : 150;
    const z = -60;
    const at = (i) => [x + side * (i / n) * w, z + Math.cos((i / n) * Math.PI * 8) * 20 - (i / n) * 90];
    for (let i = 0; i < n; i++) {
      const [p, q] = side > 0 ? [at(i), at(i + 1)] : [at(i + 1), at(i)];
      m.quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], 1400, q[1]], [p[0], 1400, p[1]], PAPER, color);
    }
  }

  /** Feste Deko der Wand: Sterne an Schnüren und eine Stadt aus Pappe (Silvester) bzw. Wolken, Hügel und Ballons. */
  decorate(m, left, right, rnd) {
    const { look } = this;
    const wide = right - left;
    if (this.season) {
      const skyline = [];
      let x = left - 500;
      while (x < right + 500) {
        const w = 70 + rnd() * 90;
        const h = 90 + rnd() * 150;
        skyline.push([x, h, w]);
        x += w;
      }
      const top = [[left - 500, 0], [x, 0]];
      for (const [sx, h, w] of [...skyline].reverse()) top.push([sx + w, h], ...(h > 190 ? [[sx + w / 2, h + 46]] : []), [sx, h]);
      m.cutout(top, WALL_Z + 60, 12, { front: rgb(look.back), back: null, edge: WHITE });
      for (const [sx, h, w] of skyline) {
        for (let wx = sx + 18; wx < sx + w - 24; wx += 30) {
          for (let wy = 26; wy < h - 30; wy += 34) if (rnd() < 0.42) m.quad([wx, wy, WALL_Z + 73], [wx + 13, wy, WALL_Z + 73], [wx + 13, wy + 17, WALL_Z + 73], [wx, wy + 17, WALL_Z + 73], PAPER, rgb('#FFD87A'));
        }
      }
    } else {
      for (const [z, h, color, f] of [[WALL_Z + 40, 150, '#4A4390', 0.0031], [WALL_Z + 85, 95, '#2A6F78', 0.0052]]) {
        const hills = [[left - 500, 0], [right + 500, 0]];
        for (let i = 40; i >= 0; i--) {
          const x = left - 500 + ((wide + 1000) * i) / 40;
          hills.push([x, h + Math.sin(x * f + z) * h * 0.42 + Math.sin(x * f * 2.3) * h * 0.14]);
        }
        m.cutout(hills, z, 12, { front: rgb(color), back: null, edge: WHITE });
      }
    }
    // Gefaltete Sterne bzw. Ballons an der Wand
    this.spots(seeded(this.season ? 11 : 23)).filter((p) => !p.fan).forEach((p, i) => {
      const z = WALL_Z + 45 + (i % 3) * 25;
      const [x, y] = this.onWall(p.x, p.y, z);
      const r = p.r * 1.15 / this.frame.unit;
      m.place(x, y, z, [0, (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.4], () => (this.season ? star(m, r, rgb(look.fans[i % 2][0])) : balloon(m, r, rgb(look.fans[(i + 1) % 4][0]), rgb(look.fans[(i + 1) % 4][1]))));
      if (!this.season) m.quad([x - 1.5, y - 170, z], [x + 1.5, y - 170, z], [x + 1.5, y - r * 1.4, z], [x - 1.5, y - r * 1.4, z], PAPER, rgb('#fff4dc', 0.7));
    });
  }

  buildCast() {
    this.actors = this.order.map((e, i) => {
      const kind = e.win ? 'win' : 'other';
      const h = this.heights[i];
      const box = new T.Group();
      const m = new Mesher();
      const s = frontScale(h);
      const [fx, fy] = FRONT(i);
      m.quad([-BOX_W / 2, 0, FRONT_Z], [BOX_W / 2, 0, FRONT_Z], [BOX_W / 2, h, FRONT_Z], [-BOX_W / 2, h, FRONT_Z], [fx, fy, BOX_W * s, h * s], WHITE);
      m.box(BOX_W, h, BOX_D, 0, 0, 0, { side: rgb('#ffffff', 0.92) });
      // Deckelklappen aus dicker Pappe, dazwischen die Naht mit Klebeband
      const flap = BOX_W / 2 + 4;
      for (const side of [-1, 1]) m.box(flap - 2, 11, BOX_D + 10, side * (flap / 2 + 1), h, 0, { front: WHITE, side: WHITE, top: rgb('#ffffff', 1.04), edge: WHITE });
      const tape = rgb('#EBC04A');
      m.quad([-23, h + 12, FRONT_Z + 6], [23, h + 12, FRONT_Z + 6], [23, h + 12, -FRONT_Z - 6], [-23, h + 12, -FRONT_Z - 6], PAPER, tape);
      m.quad([-23, h - 2, FRONT_Z + 6], [23, h - 2, FRONT_Z + 6], [23, h + 12, FRONT_Z + 6], [-23, h + 12, FRONT_Z + 6], PAPER, tape);
      box.add(this.mesh(m));
      box.position.set(this.colX(i), 0, 0);
      box.rotation.y = [0.035, -0.02, 0.04, -0.045][i];

      // Aufsteller: die ausgeschnittene Figur in einer Leiste aus Wellpappe; die Krone ist ein eigenes Teil davor (Frosch: dahinter)
      const figure = new T.Group();
      const f = new Mesher();
      const { poly, map, crown: top } = this.cutouts[i];
      const k = SCALE[kind];
      const grown = (points) => points.map(([x, y]) => [x * k, y * k]);
      f.cutout(grown(poly), -THICK / 2, THICK, { map: (x, y) => map(x / k, y / k) });
      f.box(150 * k, 10, 46, 0, 0, 0, { front: WHITE, side: WHITE, top: WHITE, edge: WHITE });
      figure.add(this.mesh(f));
      figure.scale.setScalar(this.figure);
      let crown = null;
      if (top) {
        const c = new Mesher();
        c.cutout(grown(top.poly), top.behind ? -THICK / 2 - 10 : THICK / 2 + 1, 9, { map: (x, y) => top.map(x / k, y / k) });
        crown = this.mesh(c);
        crown.userData.y = top.y * k;
        figure.add(crown);
      }
      this.root.add(box, figure);
      return { e, i, h, box, figure, crown, tall: FIGURE[kind] * this.figure };
    });
  }

  /** Schnipsel: jeder kennt Start, Flugbahn und den Platz, an dem er liegen bleibt (Boden oder Karton). */
  buildConfetti() {
    const rnd = seeded(77);
    const n = this.quality.confetti;
    const g = this.keep(new T.PlaneGeometry(1, 1));
    const mat = this.keep(new T.MeshLambertMaterial({ side: T.DoubleSide }));
    const mesh = (this.bits = this.keep(new T.InstancedMesh(g, mat, n)));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    const colors = [...this.order.filter((e) => e.win).map((e) => e.color), ...this.look.bits, ...this.look.bits];
    const color = new T.Color();
    this.pieces = Array.from({ length: n }, (_, i) => {
      mesh.setColorAt(i, color.set(colors[Math.floor(rnd() * colors.length)]));
      // Ein Teil landet gezielt auf den Kartons, der Rest streut über den Boden
      const boxed = rnd() < 0.34 ? Math.floor(rnd() * this.actors.length) : -1;
      const x = boxed >= 0 ? this.colX(boxed) + (rnd() - 0.5) * (BOX_W - 24) : this.winX + (rnd() + rnd() - 1) * 1050;
      const z = boxed >= 0 ? (rnd() < 0.5 ? 34 + rnd() * 48 : -34 - rnd() * 48) : -300 + rnd() * (STAGE_FRONT + 280);
      const on = this.actors.findIndex((a) => Math.abs(a.box.position.x - x) < BOX_W / 2 + 6 && Math.abs(z) < BOX_D / 2 + 6);
      const wait = rnd() * 0.32;
      return {
        x, z, y: on >= 0 ? this.heights[on] + 13.5 : 1.2, wait, time: 0.5 + rnd() * (0.98 - wait - 0.5),
        x0: this.winX + (rnd() - 0.5) * 420, z0: -150 + rnd() * 240, top: 620 + rnd() * 330,
        w: 13 + rnd() * 9, h: 8 + rnd() * 6, yaw: rnd() * 6.3, spin: 9 + rnd() * 14, sway: rnd() * 6.3, tilt: (rnd() - 0.5) * 0.35,
      };
    });
    this.tmp = { m: new T.Matrix4(), q: new T.Quaternion(), e: new T.Euler(), p: new T.Vector3(), s: new T.Vector3() };
    this.root.add(mesh);
  }

  moveConfetti(t) {
    const f = (t - this.winnerAt - LAND - CONFETTI) / FLIGHT;
    this.bits.visible = f > 0;
    if (f <= 0) return;
    const { m, q, e, p, s } = this.tmp;
    this.pieces.forEach((b, i) => {
      const k = Math.max(0, Math.min(1, (f - b.wait * 0.4) / (b.time + b.wait * 0.6)));
      const up = Math.min(1, k / 0.18); // hoch, dann flatternd hinunter
      const down = Math.max(0, (k - 0.18) / 0.82);
      const y0 = 300;
      const y = k < 0.18 ? y0 + (b.top - y0) * (1 - (1 - up) ** 2) : b.top + (b.y - b.top) * (down * 0.75 + down * down * 0.25);
      const out = 1 - (1 - k) ** 2;
      const loose = 1 - down ** 6; // zuletzt legt er sich flach
      const swing = Math.sin(b.sway + down * 11) * 34 * loose * Math.min(1, down * 5);
      p.set(b.x0 + (b.x - b.x0) * out + swing, y, b.z0 + (b.z - b.z0) * out);
      e.set(-Math.PI / 2 + b.tilt * 0.3 + b.spin * (1 - k) * loose, b.tilt * 0.2 + b.sway * loose * (1 - k), b.yaw);
      const size = k > 0 ? 1 : 0;
      m.compose(p, q.setFromEuler(e), s.set(b.w * size, b.h * size, 1));
      this.bits.setMatrixAt(i, m);
    });
    this.bits.instanceMatrix.needsUpdate = true;
  }

  // ---------- Bewegung ----------
  /** Szene zum Zeitpunkt t (ms seit dem Zeigen des Bildschirms). */
  update(t) {
    let shake = 0;
    const drum = drumPose(t, this);
    const jolt = joltPose(t - this.winnerAt);
    for (const a of this.actors) {
      const own = t - a.e.at;
      const pose = boxPose(own, DROP);
      a.box.visible = pose.visible;
      a.box.position.y = pose.y;
      a.box.rotation.z = pose.tilt * (a.i % 2 ? 0.16 : -0.14) + (drum && Math.sin(t / 11 + a.i * 2) * 0.008 * drum);
      const wide = 1 + (1 - pose.squash) * 0.45;
      a.box.scale.set(wide, pose.squash, wide);
      if (own > LAND) shake += Math.exp(-(own - LAND) / 110) * Math.sin((own - LAND) / 17) * (a.e.win ? 7 : 4);
      if (own > HOP) shake += Math.exp(-(own - HOP) / 90) * Math.sin((own - HOP) / 17) * 2;
      // Sprung aus der Versenkung (der Boden verdeckt den Anfang), Landung, dann die Reaktion auf den Platz
      const jump = jumpPose(own, a.h + 12 + a.tall);
      const act = reactPose(a.e.mood, own, t - this.winnerAt);
      const squash = jump.squash * act.squash;
      a.figure.visible = jump.visible;
      a.figure.position.set(a.box.position.x, (a.h + 12) * pose.squash + jump.y + act.y * a.tall + (a.e.win ? 0 : jolt * 20), -6 - 190 * jump.back - act.tip * 20);
      a.figure.rotation.set(act.tip * -1.5, [0.05, -0.03, 0.06, -0.06][a.i] + (a.e.win ? jump.turn * Math.PI * 2 : 0), act.roll + (a.e.win ? 0 : jump.turn * (a.i % 2 ? 0.5 : -0.5)));
      a.figure.scale.set(this.figure * (1 + (1 - squash) * 0.6), this.figure * squash, this.figure);
      if (a.crown) {
        const c = crownPose(own);
        a.crown.visible = c.visible;
        a.crown.position.y = a.crown.userData.y + c.y * 620;
        a.crown.rotation.z = 0.07 + c.y * 0.5;
      }
    }
    const win = t - this.winnerAt - LAND;
    this.fans.forEach((f, i) => {
      const s = (win - 90 - i * 90) / 1000;
      const k = s <= 0 ? 0 : 1 - Math.exp(-7 * s) * Math.cos(12 * s);
      f.visible = k > 0;
      f.scale.set(Math.max(0.01, k), Math.max(0.01, k), 1);
    });
    // Der Lichtkegel sucht beim Trommelwirbel über die Bühne und bleibt am Sieger hängen
    const glow = Math.max(0, Math.min(1, win / 350));
    this.spot.intensity = drum ? 6 * Math.min(1, drum * 5, (1 - drum) * 6) : 1.5 * glow;
    const seek = drum ? this.winX + Math.sin(drum * 8) * 520 * (1 - drum) : this.winX;
    this.spot.target.position.set(seek, 260, -40);
    this.spot.position.set(this.winX + 420, 1500, 1700);
    const wins = this.actors.filter((a) => a.e.win).map((a) => a.box.position.x);
    this.spot.angle = 0.13 + (drum ? 0 : (Math.max(...wins) - Math.min(...wins)) / 5200);
    this.moveConfetti(t);
    this.aim(cameraMove(t, this.winnerAt), shake);
  }

  /** k: 0 weiter Blick von der Seite, 1 Endbild. Der Fuß der mittleren Karton-Vorderseite bleibt immer an seinem Platz. */
  aim(k, shake = 0) {
    const { camera, frame } = this;
    const unit = frame.unit * (0.8 + 0.2 * k);
    const yaw = -0.3 * (1 - k) - 0.045 * k;
    const pitch = PITCH + 0.07 * (1 - k);
    const d = 540 / Math.tan((FOV * Math.PI) / 360) / unit;
    const [px, py] = [0, 170];
    camera.position.set(px + Math.sin(yaw) * Math.cos(pitch) * d, py + Math.sin(pitch) * d, FRONT_Z + Math.cos(yaw) * Math.cos(pitch) * d);
    camera.lookAt(px, py, FRONT_Z);
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const [x, y] = this.project(0, 0, FRONT_Z);
    camera.setViewOffset(1920, 1080, x - this.centre, y - frame.base + shake, 1920, 1080);
    camera.updateProjectionMatrix();
  }

  /** Punkt der Szene → Bühnen-px. */
  project(x, y, z) {
    const v = new T.Vector3(x, y, z).project(this.camera);
    return [(v.x * 0.5 + 0.5) * 1920, (0.5 - v.y * 0.5) * 1080];
  }

  /** Wo steht der Fuß des Kartons i, und wie groß erscheint er (1 = Endbild)? Danach richten sich die Schilder. */
  foot(i) {
    const x = this.colX(i);
    const [px, py] = this.project(x, 0, FRONT_Z);
    const [qx] = this.project(x + 100, 0, FRONT_Z);
    return [px, py, (qx - px) / 100 / this.frame.unit];
  }

  /**
   * Fürs Zerlegen des Endbilds (view.js): Umriss jeder Figur in Bühnen-px als Dreiecke [x, y, x, y, x, y] und ihr Fuß.
   * @returns {{foot:number[], tris:number[][]}[]}
   */
  outlines() {
    this.root.updateMatrixWorld(true);
    const v = new T.Vector3();
    return this.actors.map((a) => {
      const tris = [];
      a.figure.traverse((o) => {
        if (!o.isMesh) return;
        const { index, attributes: { position } } = o.geometry;
        const at = (k) => {
          v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(o.matrixWorld).project(this.camera);
          return [(v.x * 0.5 + 0.5) * 1920, (0.5 - v.y * 0.5) * 1080];
        };
        for (let k = 0; k < (index ?? position).count; k += 3) tris.push([...at(k), ...at(k + 1), ...at(k + 2)]);
      });
      return { tris, foot: this.project(a.figure.position.x, a.figure.position.y, a.figure.position.z) };
    });
  }

  /** Figuren unsichtbar machen; ihr Schatten bleibt liegen. */
  hideFigures(on) {
    if (!this.ghost) {
      this.ghost = this.keep(this.mat.clone());
      this.ghost.colorWrite = this.ghost.depthWrite = false;
    }
    for (const a of this.actors) a.figure.traverse((o) => { if (o.isMesh) o.material = on ? this.ghost : this.mat; });
  }

  dispose() {
    for (const x of this.trash) x.dispose();
    this.sun.shadow.dispose();
    this.sun.dispose();
    this.spot.dispose();
    this.sheet.width = this.sheet.height = 1;
    this.root.clear();
  }
}

/** Papierfächer: ringsum gefaltetes Papier, in der Mitte ein Knopf. */
function fan(m, r, [a, b]) {
  const n = 30;
  const rim = (i) => {
    const w = (i / n) * Math.PI * 2;
    return [Math.cos(w) * r, Math.sin(w) * r, i % 2 ? 20 : 2];
  };
  const hub = (i) => {
    const w = (i / n) * Math.PI * 2;
    return [Math.cos(w) * r * 0.12, Math.sin(w) * r * 0.12, i % 2 ? 14 : 8];
  };
  for (let i = 0; i < n; i++) m.quad(hub(i), rim(i), rim(i + 1), hub(i + 1), PAPER, rgb(i % 2 ? b : a));
  m.cutout(circle(r * 0.24, 20), 12, 8, { front: rgb('#FFF4DC'), back: null });
}

/** Gefalteter Papierstern: Zacken mit Grat. */
function star(m, r, color) {
  const p = Array.from({ length: 10 }, (_, i) => {
    const w = Math.PI / 2 + (i * Math.PI) / 5;
    return [Math.cos(w) * r * (i % 2 ? 0.44 : 1), Math.sin(w) * r * (i % 2 ? 0.44 : 1), 0];
  });
  const uv = [[PAPER[0], PAPER[1]], [PAPER[0] + 30, PAPER[1]], [PAPER[0], PAPER[1] + 30]];
  p.forEach((q, i) => m.tri([0, 0, r * 0.42], q, p[(i + 1) % 10], uv, color));
}

function balloon(m, r, color, dark) {
  const shape = circle(r, 26).map(([x, y]) => [x * 0.88, y * 1.08 - (y < 0 ? r * 0.1 : 0)]);
  m.cutout(shape, 0, 9, { front: color, back: null });
  m.cutout([[-r * 0.16, -r * 1.42], [r * 0.16, -r * 1.42], [0, -r * 1.12]], 0, 9, { front: dark, back: null });
  m.cutout(circle(r * 0.17, 12).map(([x, y]) => [x - r * 0.34, y * 1.7 + r * 0.45]), 9, 2, { front: rgb('#ffffff'), back: null, edge: rgb('#ffffff') });
}
