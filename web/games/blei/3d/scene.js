// Der Tisch beim Bleigießen: Wand mit Fenster, Tischplatte, zwei Kerzen, Wasserschüssel, Kelle, Teller auf dem Ständer.
// Maße in „Bühnen-px auf Höhe des Tellers“, Tisch auf y = 0, x nach rechts, z zur Kamera.
// Alles Bewegte ist eine Funktion der Zeit seit Beginn des Gusses (pour) – so geht Pause, Vorspulen und Standbild von selbst.
import * as T from '../../../vendor/three.module.min.js';
import { ball, lathe, merge, tube } from '../../golf/3d/geometry.js';
import { makeRng } from '../../../shared/util.js';
import { LACQUER, flameTexture, matcap, puffTexture, tableTexture, wallTexture } from './looks.js';

export const BOWL_X = -1500;
export const CANDLES = [-690, 1430]; // eine neben der Schüssel, eine neben dem Teller
export const PLATE_R = 280;
export const FIGURE_SCALE = 1.4; // SVG-Einheit → Welt: Teller 560 breit, Figur 400
const WATER_Y = 176;
const WATER_R = 302;
const G = 2600;
export const LAMP = 4.2; // Helligkeit der Kerze
const LADLE_R = 78;
const LADLE_YAW = 0.62;
const HIT = [22, 42]; // hier trifft der Strahl aufs Wasser (gemessen ab Mitte der Schüssel)

/** Zeiten des Gusses in s; nach END (Länge der Rundenansage) schwebt die Figur fertig über der Schüssel. */
export const POUR = { tilt: 0.25, flow: 0.55, dry: 1.3, away: 1.35, rise: 1.45, up: 2.3, END: 2.5 };

const clamp = (x) => Math.max(0, Math.min(1, x));
export const ease = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const span = (t, a, b) => clamp((t - a) / (b - a));
const mix = (a, b, k) => a + (b - a) * k;

export class Kitchen {
  constructor(season) {
    this.season = season;
    this.bag = []; // alles, was Grafikspeicher belegt
    this.root = new T.Scene();
    this.root.background = new T.Color('#0f090c');
    this.steel = this.own(new T.MeshMatcapMaterial({ matcap: this.own(matcap(LACQUER)), vertexColors: true, side: T.DoubleSide }));
    this.light();
    this.room();
    this.candles();
    this.bowl();
    this.ladle();
    this.spray();
    this.steam();
    this.plate();
  }

  own(thing) {
    this.bag.push(thing);
    return thing;
  }

  add(geometry, material, parent = this.root) {
    const m = new T.Mesh(this.own(geometry), this.own(material));
    parent.add(m);
    return m;
  }

  dispose() {
    for (const x of new Set(this.bag)) x.dispose();
    this.bag.length = 0;
    this.root.clear();
  }

  // ---------- Licht: eine Kerze mit Schatten, dazu kühles Fensterlicht ----------
  light() {
    this.root.add(new T.HemisphereLight('#8fa2d8', '#6b3a20', 1.0));
    const window = new T.DirectionalLight('#8fb0ff', 0.55);
    window.position.set(-0.7, 0.9, 0.8);
    const s = (this.candle = new T.SpotLight('#ffcb94', LAMP, 0, 0.62, 0.7, 0));
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.camera.near = 500;
    s.shadow.camera.far = 2600;
    s.shadow.bias = -0.0022;
    s.shadow.normalBias = 4;
    this.bag.push({ dispose: () => s.dispose() });
    this.root.add(window, s, s.target);
  }

  /** Licht auf eine Stelle richten; from: x-Lage der Kerze, die dort leuchtet. */
  aimLight(from, x, y) {
    this.candle.position.set(mix(x, from, 0.62), 1050, 980);
    this.candle.target.position.set(x, y, 0);
    this.candle.target.updateMatrixWorld();
  }

  // ---------- Raum ----------
  room() {
    const [x0, w] = [-3400, 6400];
    const wall = this.add(
      new T.PlaneGeometry(w, w / 4).translate(x0 + w / 2, 400, -1000),
      new T.MeshBasicMaterial({ map: this.own(wallTexture({ season: this.season, glows: [BOWL_X, CANDLES[1] * 1.62].map((x) => (x - x0) / w), window: (-2520 - x0) / w })) }),
    );
    wall.renderOrder = 2; // zuletzt: das meiste davon ist schon verdeckt

    // Der Lichtkreis der Kerzen steckt in den Eckfarben, der Schatten kommt von der Lampe
    const top = new T.PlaneGeometry(6400, 1500, 64, 15).rotateX(-Math.PI / 2).translate(x0 + w / 2, 0, -150);
    const p = top.attributes.position;
    const uv = top.attributes.uv;
    const color = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i)];
      const lit = CANDLES.reduce((s, c) => s + Math.exp(-(((x - c) / 620) ** 2) - ((z / 620) ** 2)), 0);
      const bowl = 0.5 * Math.exp(-(((x - BOWL_X) / 700) ** 2) - ((z / 600) ** 2));
      const k = 0.17 + 0.8 * lit + bowl;
      color.set([k, k * (0.82 + 0.1 * lit), k * (0.74 + 0.1 * lit)], i * 3);
      uv.setXY(i, x / 1500, z / 760);
    }
    top.setAttribute('color', new T.BufferAttribute(color, 3));
    this.table = this.add(top, new T.MeshLambertMaterial({ map: this.own(tableTexture(this.season)), vertexColors: true }));
    this.table.receiveShadow = true;
    this.table.renderOrder = 1;
  }

  candles() {
    const rnd = makeRng(3);
    const H = 380;
    const [waxes, metals] = [[], []];
    for (const cx of CANDLES) {
      const at = (g) => g.translate(cx, 0, 0);
      // Wachs leuchtet oben von innen; die rechte Seite bleibt etwas dunkler, sonst wirkte es wie eine flache Säule
      const wax = (x, y, z) => {
        const side = (x - cx) / 46;
        const k = (0.42 + 0.75 * clamp((y - 90) / (H - 90)) ** 1.6) * (0.92 - 0.3 * side * side + 0.1 * clamp(z / 46) - 0.12 * side);
        return [1.05 * k, 0.72 * k, 0.4 * k];
      };
      waxes.push([at(lathe([[0, H - 9], [26, H - 10], [36, H], [43, H - 4], [44, H - 20], [45, H * 0.75], [45, H * 0.5], [45, H * 0.25], [45, 24], [0, 24]], 28)), wax]);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rnd();
        const len = 50 + rnd() * 130;
        const drip = new T.CapsuleGeometry(6 + rnd() * 4, len, 3, 8).translate(Math.cos(a) * 44, H - 8 - len / 2, Math.sin(a) * 44);
        waxes.push([at(drip), (x, y, z) => wax(x, y, z).map((v) => v * (Math.hypot(x - cx, z) > 46 ? 1.18 : 0.8))]);
      }
      waxes.push([at(tube(3, 2, 26, 0, H - 10, 0, 6)), '#2a1a14']);
      const brass = '#c98d3c';
      metals.push([at(lathe([[0, 8], [96, 8], [116, 26], [122, 24], [104, 2], [0, 0]], 32)), brass]);
      metals.push([at(new T.TorusGeometry(24, 6, 8, 18).translate(134, 20, 0)), brass]);
    }
    this.sticks = this.add(merge(waxes), new T.MeshBasicMaterial({ vertexColors: true }));
    this.add(merge(metals), this.steel);
    this.sticks.castShadow = true;

    const flame = new T.PlaneGeometry(64, 128, 1, 6).translate(0, 52, 0);
    const mat = new T.MeshBasicMaterial({ map: this.own(flameTexture()), transparent: true, depthWrite: false });
    const halo = new T.MeshBasicMaterial({ map: this.own(puffTexture(false)), color: '#ff9a3c', transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.5 });
    this.flames = CANDLES.map((cx) => {
      const h = this.add(new T.PlaneGeometry(560, 560), halo);
      h.position.set(cx, H + 50, -70);
      const f = this.add(flame, mat);
      f.position.set(cx, H + 8, 4);
      for (const m of [h, f]) m.renderOrder = 5;
      return f;
    });
    this.halo = halo;
  }

  /** Flammen züngeln, der Lichthof atmet. */
  flicker(t) {
    this.flames.forEach((f, i) => {
      const q = t * (1 + i * 0.13) + i * 9;
      const w = Math.sin(q * 7.3) * 0.5 + Math.sin(q * 11.9 + 1) * 0.3 + Math.sin(q * 3.1) * 0.4;
      f.rotation.z = w * 0.045;
      f.scale.set(1 - w * 0.03, 1 + w * 0.055, 1);
    });
    this.halo.opacity = 0.5 + 0.03 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 3.7);
  }

  // ---------- Schüssel und Wasser ----------
  bowl() {
    const g = (this.basin = new T.Group());
    g.position.x = BOWL_X;
    this.root.add(g);
    const profile = [[0, 6], [120, 6], [126, 0], [146, 0], [150, 16], [214, 46], [276, 104], [312, 164], [330, 214], [334, 224], [326, 230], [316, 224], [306, 186], [286, 140], [220, 80], [0, 60]];
    const clay = (x, y, z) => {
      const r = Math.hypot(x, z);
      if (y > 208) return '#f0e2c4'; // heller Rand
      if (r > 300 && y > 176 && y < 200) return '#e8b84a';
      return y < 20 ? '#7a4f37' : '#2f5a8c';
    };
    const pot = this.add(merge([[lathe(profile, 56), clay]]), new T.MeshPhongMaterial({ vertexColors: true, specular: '#6a5a48', shininess: 60, side: T.DoubleSide }), g);
    pot.castShadow = pot.receiveShadow = true;

    this.water = { uTime: { value: 0 }, uStir: { value: 0 }, uGlow: { value: 0 }, uHit: { value: new T.Vector2() } };
    const rings = [];
    for (let i = 0; i <= 26; i++) rings.push([(i / 26) * WATER_R, 0]);
    const sheet = lathe(rings, 48);
    const surface = this.add(sheet, new T.ShaderMaterial({ uniforms: this.water, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, side: T.DoubleSide }), g);
    surface.position.y = WATER_Y;
  }

  // ---------- Kelle mit flüssigem Metall ----------
  ladle() {
    const g = (this.spoon = new T.Group());
    g.rotation.y = LADLE_YAW;
    this.root.add(g);
    const tilt = (this.spoonTilt = new T.Group());
    g.add(tilt);
    const R = LADLE_R;
    const arc = (r, up) => Array.from({ length: 13 }, (_, i) => { const a = -Math.PI / 2 + (i / 12) * (Math.PI / 2); return [Math.cos(a) * r, Math.sin(a) * r + up]; });
    const shell = lathe([...arc(R + 7, 0), [R + 9, 6], [R + 3, 9], [R, 2], ...arc(R, 0).reverse()], 32);
    // Schnaupe: Rand vorn (Gießseite +z) ein Stück herausziehen
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      if (z > 0 && y > -R * 0.5) p.setZ(i, z + 24 * Math.exp(-((x / 20) ** 2)) * clamp((y + R * 0.5) / (R * 0.5)));
    }
    shell.computeVertexNormals();
    const parts = [
      [shell, '#a9b0c4'],
      [new T.CylinderGeometry(9, 11, 170, 10).rotateZ(Math.PI / 2).translate(-R - 80, 4, 0), '#a9b0c4'],
      [new T.CapsuleGeometry(20, 330, 4, 14).rotateZ(Math.PI / 2).translate(-R - 330, 4, 0), '#a2623a'],
      [new T.CylinderGeometry(23, 23, 26, 14).rotateZ(Math.PI / 2).translate(-R - 160, 4, 0), '#d8a23e'],
    ];
    const m = new T.Mesh(this.own(merge(parts)), this.steel);
    m.castShadow = true;
    tilt.add(m);
    this.melt = { uTime: { value: 0 }, uColor: { value: new T.Color('#e8b84a') } };
    const pool = (this.pool = this.add(new T.CircleGeometry(1, 36).rotateX(-Math.PI / 2), new T.ShaderMaterial({ uniforms: this.melt, vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT }), g));
    pool.renderOrder = 0;

    this.jet = { uFrom: { value: new T.Vector3() }, uSpeed: { value: new T.Vector3() }, uSpan: { value: new T.Vector2() }, uR: { value: 13 }, uTime: this.melt.uTime, uColor: this.melt.uColor };
    const tubeShape = new T.CylinderGeometry(1, 1, 1, 12, 26, true);
    this.stream = this.add(tubeShape, new T.ShaderMaterial({ uniforms: this.jet, vertexShader: JET_VERTEX, fragmentShader: JET_FRAGMENT, side: T.DoubleSide }));
    this.stream.frustumCulled = false;
  }

  /** Haltung der Kelle: Lage, Kippwinkel und wo der Strahl beginnt. */
  poseLadle(t) {
    const out = ease(span(t, POUR.away, POUR.away + 0.55));
    const x = BOWL_X - 62 - out * 760;
    const y = 372 + (1 - ease(span(t, -0.35, 0.3))) * 120 + out * 150;
    const z = -44 + out * 420;
    this.spoon.position.set(x, y, z);
    this.spoon.visible = t > -0.35 && t < POUR.away + 0.6;
    const tilt = 1.12 * ease(span(t, POUR.tilt, POUR.dry)) - 0.95 * ease(span(t, POUR.away, POUR.away + 0.4));
    this.spoonTilt.rotation.x = tilt;
    // Der Spiegel bleibt waagerecht und steht beim Gießen genau an der Schnaupe – in einer Halbkugel passt das immer
    const fill = Math.max(0.3 + 0.6 * ease(span(t, POUR.flow, POUR.dry)), Math.sin(Math.max(0, tilt)));
    this.pool.visible = t < POUR.dry;
    this.pool.position.y = -LADLE_R * fill;
    this.pool.scale.setScalar(LADLE_R * Math.sqrt(Math.max(0.02, 1 - fill * fill)) * 1.03);
    const lip = LADLE_R + 20;
    const [ly, lz] = [Math.sin(-tilt) * lip + 6, Math.cos(tilt) * lip];
    return [x + Math.sin(LADLE_YAW) * lz, y + ly, z + Math.cos(LADLE_YAW) * lz];
  }

  /** Alles, was beim Guss passiert, zur Zeit t (s seit Beginn; auch weit nach dem Ende gültig). */
  pour(t, clock) {
    const lip = this.poseLadle(Math.min(t, POUR.dry)); // der Rest des Strahls fällt gerade weiter, auch wenn die Kelle schon weg ist
    this.poseLadle(t);
    const v = [Math.sin(LADLE_YAW) * 70, -40, Math.cos(LADLE_YAW) * 70];
    const fall = (v[1] + Math.sqrt(v[1] * v[1] + 2 * G * Math.max(1, lip[1] - WATER_Y))) / G;
    const flowing = t > POUR.flow && t < POUR.dry + fall;
    this.stream.visible = flowing;
    this.jet.uFrom.value.set(...lip);
    this.jet.uSpeed.value.set(...v);
    this.jet.uSpan.value.set(Math.max(0, t - POUR.dry), Math.min(fall, t - POUR.flow));
    this.jet.uR.value = 15 * (0.55 + 0.45 * Math.sin(Math.PI * span(t, POUR.flow - 0.1, POUR.dry + 0.15)));
    const hit = HIT;
    const first = POUR.flow + 0.36;
    this.melt.uTime.value = clock;
    this.water.uTime.value = clock;
    this.water.uHit.value.set(hit[0], hit[1]);
    const pouring = ease(span(t, first, first + 0.12)) * (1 - ease(span(t, POUR.dry + 0.2, POUR.dry + 1.8)));
    const rising = ease(span(t, POUR.rise + 0.05, POUR.rise + 0.25)) * (1 - ease(span(t, POUR.up - 0.3, POUR.up + 1.6)));
    this.water.uStir.value = Math.max(pouring, rising * 0.8);
    this.water.uGlow.value = pouring * (1 - ease(span(t, POUR.dry + 0.1, POUR.rise + 0.5)));
    this.poseSpray(t, first, hit);
    this.poseSteam(t, first, hit);
  }

  // ---------- Spritzer und Dampf ----------
  spray() {
    const rnd = makeRng(11);
    this.drops = Array.from({ length: 54 }, (_, i) => {
      const a = rnd() * Math.PI * 2;
      const drip = i >= 40; // fällt später von der Figur
      return drip
        ? { drip, at: POUR.up - 0.45 + (i - 40) * 0.075, x: (rnd() - 0.5) * 210, size: 4 + rnd() * 4 }
        : { at: rnd() * 0.72, x: Math.cos(a), z: Math.sin(a), out: 60 + rnd() * 190, up: 330 + rnd() * 420, size: 4 + rnd() * 6.5, hot: i % 5 === 0 };
    });
    const mesh = (this.sprayMesh = new T.InstancedMesh(this.own(new T.IcosahedronGeometry(1, 1)), this.own(new T.MeshMatcapMaterial({ matcap: this.steel.matcap })), this.drops.length));
    this.drops.forEach((d, i) => mesh.setColorAt(i, new T.Color(d.hot ? '#ffb040' : '#cfeaff').multiplyScalar(2.2)));
    this.bag.push(mesh);
    mesh.frustumCulled = false;
    this.root.add(mesh);
  }

  poseSpray(t, first, hit) {
    const m = new T.Matrix4();
    let any = false;
    this.drops.forEach((d, i) => {
      const q = t - (d.drip ? d.at : first + d.at);
      let [x, y, z] = [0, -1, 0];
      if (d.drip) {
        [x, y, z] = [d.x, 330 - 0.5 * G * q * q, 30];
      } else {
        [x, y, z] = [hit[0] + d.x * (12 + d.out * q), WATER_Y + d.up * q - 0.5 * 1500 * q * q, hit[1] + d.z * (12 + d.out * q)];
      }
      const inBowl = Math.hypot(x, z) < WATER_R + 8;
      const shown = q > 0 && q < 1.4 && y > (inBowl ? WATER_Y - 4 : 0);
      any = any || shown;
      const s = shown ? d.size : 0;
      m.makeScale(s, s * 1.25, s).setPosition(BOWL_X + x, y, z);
      this.sprayMesh.setMatrixAt(i, m);
    });
    this.sprayMesh.visible = any;
    this.sprayMesh.instanceMatrix.needsUpdate = any;
  }

  steam() {
    const n = 11;
    const rnd = makeRng(23);
    this.puffs = Array.from({ length: n }, (_, i) => ({ at: i * 0.13, x: (rnd() - 0.5) * 210, z: (rnd() - 0.5) * 80, up: 120 + rnd() * 90, turn: rnd() * 6, life: 1.25 + rnd() * 0.7 }));
    const g = new T.BufferGeometry();
    this.puffAt = new T.BufferAttribute(new Float32Array(n * 3), 3);
    this.puffLook = new T.BufferAttribute(new Float32Array(n * 3), 3); // Größe, Deckkraft, Drehung
    g.setAttribute('position', this.puffAt);
    g.setAttribute('look', this.puffLook);
    this.puffScale = { value: 1 };
    this.cloud = new T.Points(this.own(g), this.own(new T.ShaderMaterial({
      uniforms: { uMap: { value: this.own(puffTexture(true)) }, uScale: this.puffScale }, vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT, transparent: true, depthWrite: false,
    })));
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 6;
    this.root.add(this.cloud);
  }

  poseSteam(t, first, hit) {
    let any = false;
    this.puffs.forEach((p, i) => {
      const k = (t - first - p.at) / p.life;
      const on = k > 0 && k < 1;
      any = any || on;
      this.puffAt.setXYZ(i, BOWL_X + hit[0] * 0.6 + p.x * (0.5 + 0.5 * k) + Math.sin(k * 4 + p.turn) * 16, WATER_Y + 30 + p.up * k * 1.9, p.z + 40);
      this.puffLook.setXYZ(i, on ? 90 + 150 * Math.sqrt(k) : 0, on ? 0.5 * Math.min(1, k * 6) * (1 - k) ** 1.3 : 0, p.turn + k);
    });
    this.cloud.visible = any;
    this.puffAt.needsUpdate = this.puffLook.needsUpdate = any;
  }

  // ---------- Teller auf dem Drehständer ----------
  plate() {
    this.pivot = new T.Group(); // Mitte der Figur; dreht sich um die Senkrechte
    this.dish = new T.Group(); // nach hinten geneigt, genau zur Kamera
    this.pivot.add(this.dish);
    this.root.add(this.pivot);
    const glaze = (x, y, z) => {
      const r = Math.hypot(x, z);
      if (r > 270) return '#d9a441';
      if (r > 214) return '#3f70b4';
      if (r > 206) return '#d9a441';
      return '#1d3c70';
    };
    // Lathe steht auf y; nach vorn gedreht zeigt der Teller zur Kamera. Farbkanten brauchen eigene Ringe.
    // Umgedreht aufgezählt, damit die Normalen nach vorn schauen.
    const face = [[0, 0], [70, 0], [140, 0], [205, 0], [207, 0.4], [213, 1.2], [215, 1.6], [240, 6], [268, 13], [271, 14], [PLATE_R, 15], [PLATE_R, 9], [240, -4], [200, -10], [0, -10]];
    const china = this.add(merge([[lathe(face.reverse(), 72), glaze]]).rotateX(Math.PI / 2), new T.MeshPhongMaterial({ vertexColors: true, specular: '#241c14', shininess: 30, side: T.DoubleSide }), this.dish);
    china.castShadow = china.receiveShadow = true;
    const wood = '#8a5230';
    const parts = [];
    for (const s of [-1, 1]) {
      const a = 0.42 * s;
      const at = (r, z, g) => g.translate(Math.sin(a) * r, -Math.cos(a) * r, z);
      parts.push([at(PLATE_R + 9, 6, new T.CapsuleGeometry(9, 34, 4, 10).rotateX(Math.PI / 2)), '#d8a23e']);
    }
    parts.push([new T.TorusGeometry(PLATE_R + 4, 9, 8, 30, 1.1).rotateZ(-Math.PI / 2 - 0.55).translate(0, 0, -20), wood]);
    this.cradle = new T.Mesh(this.own(merge(parts)), this.steel);
    this.dish.add(this.cradle);
    this.pole = new T.Mesh(this.own(merge([[tube(15, 12, 1, 0, 0, 0, 14), wood]])), this.steel);
    this.foot = new T.Mesh(this.own(merge([[lathe([[0, 40], [18, 38], [26, 26], [110, 20], [128, 12], [130, 0], [0, 0]], 40), wood], [ball(5, 118, 15, 0), '#d8a23e']])), this.steel);
    for (const m of [this.cradle, this.pole, this.foot]) m.castShadow = true;
    this.root.add(this.pole, this.foot);
  }

  /**
   * Teller hinstellen. at: Mitte der Figur, size: Größe (1 = Teller 560 breit), lean: Neigung zur Kamera,
   * turn: Drehung um die Senkrechte, lift: Abstand der Figur vom Tellerboden.
   */
  posePlate(at, size, lean, turn, lift) {
    this.pivot.position.copy(at);
    this.pivot.rotation.y = turn;
    this.pivot.scale.setScalar(size);
    this.dish.rotation.x = -lean;
    this.dish.children[0].position.z = this.cradle.position.z = -lift;
    const bottom = at.y - (Math.cos(lean) * PLATE_R + Math.sin(lean) * (lift + 20)) * size;
    const z = at.z + (Math.sin(lean) * PLATE_R - Math.cos(lean) * (lift + 20)) * size;
    this.foot.position.set(at.x, 0, z * 0.6);
    this.foot.rotation.y = turn;
    this.foot.scale.setScalar(size);
    this.pole.position.set(at.x, 20 * size, z * 0.6);
    this.pole.scale.set(size, Math.max(1, bottom - 20 * size + 8), size);
    this.pole.rotation.x = Math.atan2(z * 0.4, Math.max(1, bottom));
    this.pivot.updateMatrixWorld(true);
  }
}

// ---------- Kleine Shader ----------
const RIPPLE = `
uniform float uTime, uStir;
uniform vec2 uHit;
/* Höhe und Steigung des Wassers: Ringe um die Einschlagstelle, dazu ein ruhiges Schwappen */
vec3 ripple(vec2 p) {
  vec2 d = p - uHit;
  float r = length(d) + 0.001;
  float amp = uStir * 9.0 * exp(-r / 190.0) * smoothstep(0.0, 26.0, r);
  float w = r * 0.115 - uTime * 17.0;
  vec2 slope = d / r * cos(w) * 0.115 * amp;
  float h = sin(w) * amp;
  float a = p.x * 0.021 + uTime * 1.3;
  float b = p.y * 0.027 - uTime * 1.1 + p.x * 0.011;
  h += sin(a) + sin(b);
  slope += vec2(cos(a) * 0.021 + cos(b) * 0.011, cos(b) * 0.027) * 1.4;
  return vec3(h, slope);
}`;
const WATER_VERTEX = `${RIPPLE}
varying vec2 vAt;
varying vec3 vEye;
void main() {
  vAt = position.xz;
  vec4 w = modelMatrix * vec4(position.x, ripple(position.xz).x * smoothstep(300.0, 250.0, length(position.xz)), position.z, 1.0);
  vEye = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WATER_FRAGMENT = `${RIPPLE}
uniform float uGlow;
varying vec2 vAt;
varying vec3 vEye;
void main() {
  vec3 n = normalize(vec3(-ripple(vAt).yz * 2.2, 1.0).xzy);
  vec3 e = normalize(vEye);
  float r = length(vAt) / 302.0;
  vec3 m = reflect(-e, n);
  float fresnel = 0.08 + 0.75 * pow(1.0 - max(0.0, dot(e, n)), 3.0);
  /* Tiefe: Mitte dunkel, zum Rand hin schimmert die Glasur durch */
  vec3 deep = mix(vec3(0.012, 0.075, 0.13), vec3(0.05, 0.24, 0.36), smoothstep(0.25, 1.0, r));
  deep += vec3(0.03, 0.1, 0.12) * smoothstep(0.55, 0.0, abs(sin(vAt.x * 0.03 + n.x * 9.0) * sin(vAt.y * 0.036 + n.z * 9.0) - 0.4)) * 0.35;
  /* Spiegelbild der dunklen Küche: warm bei der Kerze, kühl am Fenster */
  vec3 room = mix(vec3(0.05, 0.03, 0.03), vec3(0.16, 0.24, 0.42), smoothstep(0.1, -0.9, m.x) * smoothstep(0.0, 0.7, m.y));
  vec3 lamp = normalize(vec3(0.62, 0.42, -0.45));
  float shine = max(0.0, dot(m, lamp));
  vec3 c = mix(deep, room, fresnel) + vec3(1.0, 0.56, 0.2) * (pow(shine, 60.0) * 1.6 + pow(shine, 8.0) * 0.16);
  c += vec3(0.6, 0.75, 0.85) * uStir * smoothstep(0.35, 0.75, length(n.xz)) * 0.4;
  float d = length(vAt - uHit);
  c += uGlow * (vec3(1.0, 0.42, 0.08) * exp(-d * d / 5200.0) * 1.1 + vec3(1.0, 0.8, 0.45) * exp(-d * d / 900.0));
  c *= 1.0 - 0.45 * smoothstep(0.93, 1.0, r);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;
const POOL_VERTEX = `
varying vec2 vAt;
void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/* Flüssiges Metall: in der Mitte blendend hell, zum Rand satt in der Farbe des Metalls */
const MOLTEN = `
uniform vec3 uColor;
vec3 molten(float heat) { return mix(uColor * vec3(1.0, 0.42, 0.16) * 1.1, vec3(1.0, 0.86, 0.55), heat); }`;
const POOL_FRAGMENT = `${MOLTEN}
uniform float uTime;
varying vec2 vAt;
void main() {
  float r = length(vAt);
  float swirl = sin(vAt.x * 7.0 + sin(vAt.y * 5.0 + uTime * 2.0) * 1.4 + uTime) * 0.5 + 0.5;
  gl_FragColor = vec4(molten(clamp(1.05 - r * r * 0.9 - swirl * 0.35, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}`;
const JET_VERTEX = `
uniform vec3 uFrom, uSpeed;
uniform vec2 uSpan;
uniform float uR, uTime;
varying vec3 vN;
void main() {
  float k = 0.5 - position.y; /* 0 oben, 1 unten */
  float s = mix(uSpan.x, uSpan.y, k);
  vec3 at = uFrom + uSpeed * s - vec3(0.0, ${(G / 2).toFixed(1)} * s * s, 0.0);
  float r = uR * (0.62 + 0.5 * exp(-s * 9.0)) * (1.0 + 0.16 * sin(s * 42.0 - uTime * 24.0));
  r *= smoothstep(0.0, 0.05, k + step(uSpan.x, 0.0001)) * (1.0 - 0.5 * smoothstep(0.93, 1.0, k));
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(cameraPosition - at)));
  vec3 front = normalize(cross(side, vec3(0.0, 1.0, 0.0)));
  vec3 n = side * position.x + front * position.z;
  vN = vec3(position.x, 0.0, position.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(at + n * r, 1.0);
}`;
const JET_FRAGMENT = `${MOLTEN}
varying vec3 vN;
void main() {
  gl_FragColor = vec4(molten(smoothstep(0.98, 0.3, abs(normalize(vN).x + 0.12))), 1.0);
  #include <colorspace_fragment>
}`;
const PUFF_VERTEX = `
attribute vec3 look;
uniform float uScale;
varying float vAlpha;
varying vec2 vTurn;
void main() {
  vAlpha = look.y;
  vTurn = vec2(cos(look.z), sin(look.z));
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_PointSize = look.x * uScale / -p.z;
}`;
const PUFF_FRAGMENT = `
uniform sampler2D uMap;
varying float vAlpha;
varying vec2 vTurn;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  q = vec2(q.x * vTurn.x - q.y * vTurn.y, q.x * vTurn.y + q.y * vTurn.x) + 0.5;
  gl_FragColor = vec4(0.86, 0.84, 0.88, texture2D(uMap, q).a * vAlpha);
  #include <colorspace_fragment>
}`;
