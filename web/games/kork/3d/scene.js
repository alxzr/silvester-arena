// Korkenknall in 3D: alles, was sich bewegt, dazu Licht und Material. Die Kamera schaut genau von vorn: Auf der Spielebene
// (z = 0) ist eine Einheit ein Bühnen-px, und was weiter hinten liegt, wird um denselben Faktor größer und weiter außen
// gezeichnet – jedes Ziel steht im Bild also exakt dort, wo es die Spiellogik (logic.js) hat.
//
// update() legt je Bild nichts an: Schwärme und Bänder haben feste Plätze, Zwischenwerte stehen in den Feldern unten.
import * as T from '../../../vendor/three.module.min.js';
import '../../golf/3d/shadows.js';
import { BASE_Y, BOTTLE_H, GRAVITY, H, RELOAD, W, clampAngle, muzzle, speedOf, tiltOf } from '../logic.js';
import { BALLOON_COLORS, TEXTS, popScale } from '../render.js';
import { BITS_LIFE, SCENE_TOP } from '../../kit/bits.js';
import * as B from './bodies.js';
import { INK, Mesh, Swarm, rgb } from './mesh.js';
import { paintGlow, paintSheet, random } from './print.js';
import { buildSet } from './set.js';
import { Texts } from './texts.js';

export const CH = H + SCENE_TOP;
const FOV = 30;
const D = CH / 2 / Math.tan((FOV * Math.PI) / 360); // Abstand der Kamera von der Spielebene
const CY = BASE_Y - (H - CH / 2); // Bildmitte
const scaleAt = (z) => (D - z) / D;
/** Spielfeld-px → Punkt in Tiefe z, der im Bild an derselben Stelle liegt. */
const px = (x, z) => (x - W / 2) * scaleAt(z);
const py = (y, z) => CY + (BASE_Y - y - CY) * scaleAt(z);
const facing = (x) => -Math.atan2(x, D) * 0.9;
const Z_TARGET = -150; // Ziele fliegen hinter der Theke und vor dem Geländer
const Z_CORK = 24;
const Z_FX = Z_TARGET + 90;
const GOLD = '#FFD23F';
const SKY = ['#FFD23F', '#FF5FA2', '#2ED3E6', '#3FE08F', '#B38CFF'];
const SALVOS = 7;
const TAIL = 4;
const CORKS = 20;
const TRAIL = 24;
const SEGMENTS = CORKS * TRAIL * 2;
const FLASH_REACH = 1100;

// ---------- Eingriff in die Shader ----------
// Glanz und Eigenlicht je Ecke, heller Saum, Spiegelung – und ein Lichtblitz: Er rechnet wie ein PointLight von
// three.js, aber nur, solange es wirklich blitzt. Eine echte Lampe kostete auch dunkel auf jedem Pixel.
const FLASH = `
#ifdef FLASH
  if (uFlash.w > 0.0) {
    vec3 toFlash = uFlash.xyz + vViewPosition;
    float far = dot(toFlash, toFlash);
    float fade = clamp(1.0 - far * far * ${(1 / FLASH_REACH ** 4).toExponential(6)}, 0.0, 1.0);
    outgoingLight += diffuseColor.rgb * uFlashColor * (uFlash.w * fade * fade * max(dot(normal, toFlash) * inversesqrt(far), 0.0));
  }
#endif`;
function patch(shader) {
  Object.assign(shader.uniforms, this.userData.uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float shine;\nvarying float vShine;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = shine;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vShine;\nuniform vec4 uFlash;\nuniform vec3 uFlashColor;')
    .replace('#include <specularmap_fragment>', 'float specularStrength = max(vShine, 0.0);')
    .replace('#include <opaque_fragment>', `${FLASH}
#ifdef RIM
  vec3 view = normalize(vViewPosition);
  float edge = 1.0 - max(dot(normal, view), 0.0);
  outgoingLight += diffuseColor.rgb * 0.1 + (diffuseColor.rgb * 0.75 + 0.2) * vec3(0.78, 0.88, 1.0) * edge * edge * edge * 0.75;
#ifdef MIRROR
  vec3 echo = reflect(-view, normal);
  outgoingLight += max(vShine, 0.0) * (vec3(0.30, 0.36, 0.52) * smoothstep(0.42, 0.62, echo.y) * (1.0 - 0.6 * smoothstep(0.62, 0.95, echo.y)) + vec3(0.20, 0.09, 0.03) * smoothstep(0.45, 0.9, -echo.y));
#endif
#endif
  if (vShine < -0.5) outgoingLight = diffuseColor.rgb;
#include <opaque_fragment>`);
}

const m1 = new T.Matrix4();
const m2 = new T.Matrix4();
const WINGS = [1, -1].map((side) => ({ side, at: new T.Vector3(-2, 26, side * 24) }));
const ONE = new T.Vector3(1, 1, 1);
const q1 = new T.Quaternion();
const e1 = new T.Euler();

export class KorkScene {
  /** @param {{players:{id:string,name:string,color:string}[], season:boolean, year:number, quality:object, width:number}} o width: Bildbreite in px */
  constructor({ players, season, year, quality, width }) {
    Object.assign(this, { players, season, year, quality });
    this.color = Object.fromEntries(players.map((p) => [p.id, p.color]));
    this.root = new T.Scene();
    this.camera = new T.PerspectiveCamera(FOV, W / CH, 400, D + 1100);
    this.camera.position.set(0, CY, D);
    this.clock = 0;
    this.swarms = [];
    this.materials = {}; // Stufe → Rolle → Material
    this.textures = [];
    this.uniforms = { uFlash: { value: new T.Vector4(0, 0, 0, 0) }, uFlashColor: { value: new T.Color() } };
    this.flash = { x: 0, y: 0, z: 0, power: 0 };
    this.depthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }); // Schatten der Schwärme, aus demselben Grund
    this.random = random(41);
    this.texts = new Texts({ w: W, h: CH, top: SCENE_TOP, scale: width / W });
    this.pointScale = { value: width / W };
  }

  /** Aufbau in kleinen Schritten, damit Regelkarte und Countdown dabei nicht stocken. */
  *build() {
    this.sheet = this.texture(yield* paintSheet(this.players, this.season ? this.year : null), T.RepeatWrapping);
    this.glow = this.texture(paintGlow());
    yield* this.texts.paint();
    this.textures.push(this.texts.map);
    this.root.add(this.texts.mesh);
    this.makeMaterials(this.quality);
    this.lights();
    const lights = yield* buildSet((z, mesh, o) => this.hang(z, mesh, o), this.season);
    this.glows(lights);
    yield;
    yield* this.bodies();
    yield* this.effects();
  }

  texture(canvas, wrap = T.ClampToEdgeWrapping) {
    const t = new T.CanvasTexture(canvas);
    Object.assign(t, { colorSpace: T.SRGBColorSpace, wrapS: wrap, anisotropy: 4 });
    this.textures.push(t);
    return t;
  }

  // ---------- Material und Licht ----------
  makeMaterials(q) {
    if (this.materials[q.name]) return this.materials[q.name];
    const make = (o, ...defines) => {
      const M = defines.includes('MIRROR') ? T.MeshPhongMaterial : T.MeshLambertMaterial;
      const m = new M({ map: this.sheet, vertexColors: true, ...(defines.includes('MIRROR') ? { specular: '#9aa3b8', shininess: 55 } : {}), ...o });
      m.defines = { ...m.defines, ...Object.fromEntries(defines.map((d) => [d, ''])) };
      m.userData.uniforms = this.uniforms;
      m.onBeforeCompile = patch;
      return m;
    };
    const lit = q.gloss ? ['FLASH'] : [];
    const body = [...lit, ...(q.rim ? ['RIM'] : []), ...(q.gloss ? ['MIRROR'] : [])];
    // „swarm“ und „body“ sind gleich, aber getrennt: Teilten sich Schwarm und Einzelnetz ein Material, suchte three.js bei
    // jedem Wechsel dazwischen, also viele Male je Bild, das passende Programm neu heraus
    return (this.materials[q.name] = {
      set: make({}, ...lit),
      body: make({}, ...body),
      swarm: make({}, ...body),
      away: make({ color: '#5d6390' }, ...body), // Platz setzt aus: Flasche im Halbdunkel
      paper: make({ side: T.DoubleSide }, ...lit),
    });
  }

  /** Netz anmelden: role sagt, welches Material es je Stufe trägt. */
  put(object, role) {
    object.userData.role = role;
    object.material = this.materials[this.quality.name][role];
    this.root.add(object);
    return object;
  }

  lights() {
    this.root.add(new T.HemisphereLight('#dfe6ff', '#9a7fb0', 1.75));
    const s = (this.sun = new T.DirectionalLight('#ffeccd', 2.6));
    s.target.position.set(0, 380, -350);
    s.position.set(-0.42 * 1800, 380 + 0.62 * 1800, -350 + 1800);
    s.castShadow = this.quality.shadow > 0;
    s.shadow.mapSize.set(this.quality.shadow || 1024, this.quality.shadow || 1024);
    Object.assign(s.shadow.camera, { left: -1320, right: 1320, top: 760, bottom: -760, near: 900, far: 3300 });
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = 2.5;
    this.root.add(s, s.target);
  }

  // ---------- Kulisse ----------
  hang(z, mesh, { casts = true, sky = false } = {}) {
    const m = this.put(new T.Mesh(mesh.done()), 'set');
    const k = scaleAt(z);
    m.position.set(0, CY * (1 - k), z);
    m.scale.set(k, k, 1);
    m.castShadow = casts && z < 0;
    m.receiveShadow = !sky; // Schatten auf dem Himmel sähen aus wie Flecken neben den Zielen
    m.updateMatrix();
    m.matrixAutoUpdate = false;
  }

  glows(lights) {
    const [pos, uv, col] = [[], [], []];
    for (const [x, y, z, r, ...c] of lights) {
      const k = scaleAt(z);
      const [cx, cy, s] = [x * k, CY + (y - CY) * k, r * k];
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        pos.push(cx + (u * 2 - 1) * s, cy + (v * 2 - 1) * s, z);
        uv.push(u, v);
        col.push(...c);
      }
    }
    const g = new T.BufferGeometry();
    for (const [n, a, i] of [['position', pos, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(n, new T.Float32BufferAttribute(a, i));
    this.glowMaterial = new T.MeshBasicMaterial({ map: this.glow, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    this.halo = new T.Mesh(g, this.glowMaterial);
    this.halo.visible = this.quality.rim;
    this.root.add(this.halo);
  }

  // ---------- alles, was sich bewegt ----------
  swarm(geometry, max, role = 'swarm', shadow = true) {
    const s = new Swarm(geometry, null, max, { shadow });
    s.mesh.customDepthMaterial = this.depthMaterial;
    this.put(s.mesh, role);
    this.swarms.push(s);
    return s;
  }

  *bodies() {
    for (const [name, make, max, shadow] of [
      ['balloon', B.balloon, 20], ['string', B.balloonString, 20, false], ['star', B.star, 18], ['bomb', B.bomb, 18], ['clover', B.clover, 18],
      ['pig', B.pig, 18], ['wing', B.wing, 36], ['glass', B.glass, 12], ['tray', B.tray, 2], ['cork', B.cork, CORKS], ['dot', B.dot, 56, false],
    ]) {
      this[name] = this.swarm(make(), max, 'swarm', shadow !== false);
      yield;
    }
    const [flash, ring] = [B.flash(), B.luckyRing()];
    this.bottles = [];
    for (const [i, p] of this.players.entries()) {
      const group = new T.Group();
      const part = (g) => {
        const m = this.put(new T.Mesh(g), 'body');
        group.add(m);
        return m;
      };
      const body = part(B.bottle(i, p.color));
      body.castShadow = true;
      const cork = part(this.cork.mesh.geometry);
      cork.scale.setScalar(1 / 1.3);
      const bang = part(flash);
      bang.position.y = BOTTLE_H;
      const luck = this.put(new T.Mesh(ring), 'body');
      luck.position.set(0, 130, -34);
      this.root.add(group);
      this.bottles.push({ group, body, cork, bang, luck, away: false });
      yield;
    }
  }

  *effects() {
    this.ring = this.swarm(B.ring(0.05), 24, 'paper', false);
    this.mark = this.swarm(B.ring(0.09, true), 24, 'paper', false);
    this.burst = this.swarm(B.burst(), 6, 'swarm', false);
    this.puff = this.swarm(B.puff(), 40, 'swarm', false);
    this.scrap = this.swarm(new Mesh().quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0], '#ffffff').done(), 260, 'paper', false);
    yield;
    const g = new T.PlaneGeometry(2, 2);
    g.setAttribute('color', new T.Float32BufferAttribute(new Array(12).fill(1), 3));
    this.sparkMaterial = this.glowMaterial.clone();
    this.sparkle = new Swarm(g, this.sparkMaterial, 56, { shadow: false });
    this.root.add(this.sparkle.mesh);
    this.swarms.push(this.sparkle);
    this.ribbons();
    yield;
    if (this.season) this.fireworks();
    yield;
  }

  /** Flugspuren: ein gemeinsames Band-Netz aus einzelnen Vierecken, je Bild neu gefüllt. */
  ribbons() {
    const g = new T.BufferGeometry();
    for (const n of ['position', 'color']) g.setAttribute(n, new T.BufferAttribute(new Float32Array(SEGMENTS * 12), 3).setUsage(T.DynamicDrawUsage));
    const index = new Uint16Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setIndex(new T.BufferAttribute(index, 1));
    this.ribbonMaterial = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
    this.ribbon = new T.Mesh(g, this.ribbonMaterial);
    this.ribbon.frustumCulled = false;
    this.root.add(this.ribbon);
    this.side = { x: new Float32Array(TRAIL + 1), y: new Float32Array(TRAIL + 1) };
  }

  /** Raketen am Himmel: Die Bahn jedes Funkens rechnet der Grafikchip, JavaScript stößt nur an. */
  fireworks() {
    const n = 96;
    const total = SALVOS * n * TAIL;
    const v = new Float32Array(total * 3);
    const lag = new Float32Array(total);
    const no = new Float32Array(total);
    const r = random(5);
    for (let j = 0, s = 0; s < SALVOS; s++) {
      for (let i = 0; i < n; i++) {
        const up = 1 - (2 * (i + 0.5)) / n; // gleichmäßig auf der Kugel
        const a = i * 2.39996;
        const w = Math.sqrt(1 - up * up);
        const k = 0.86 + r() * 0.22;
        for (let t = 0; t < TAIL; t++, j++) {
          v.set([Math.cos(a) * w * k, up * k, Math.sin(a) * w * k], j * 3);
          lag[j] = t;
          no[j] = s;
        }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(v, 3));
    g.setAttribute('lag', new T.BufferAttribute(lag, 1));
    g.setAttribute('no', new T.BufferAttribute(no, 1));
    this.starts = Array.from({ length: SALVOS }, () => new T.Vector4(0, 0, 0, -99));
    this.tints = Array.from({ length: SALVOS }, () => new T.Vector4(1, 1, 1, 200));
    this.skyMaterial = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { clock: { value: 0 }, starts: { value: this.starts }, tints: { value: this.tints }, scale: this.pointScale },
      vertexShader: `attribute float lag; attribute float no; uniform float clock, scale; uniform vec4 starts[${SALVOS}]; uniform vec4 tints[${SALVOS}]; varying vec3 f;
        void main() {
          vec4 s = starts[int(no)]; vec4 c = tints[int(no)];
          float t = clock - s.w - lag * 0.045;
          float alive = step(0.0, t) * step(t, 1.9);
          vec3 p = s.xyz + position * c.w * (1.0 - exp(-2.6 * t)) - vec3(0.0, 62.0 * t * t, 0.0);
          float fade = alive * (1.0 - smoothstep(0.9, 1.9, t)) * (1.0 - lag * 0.21);
          float twinkle = 0.75 + 0.25 * sin(clock * 26.0 + float(gl_VertexID) * 2.4);
          f = mix(vec3(0.7), c.rgb, smoothstep(0.0, 0.16, t)) * fade * twinkle;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = alive * (10.5 - lag * 1.7) * smoothstep(-0.02, 0.3, t) * scale;
          if (fade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `varying vec3 f; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); float a = max(1.0 - d, 0.0); gl_FragColor = vec4(f * (a * a * 1.1 + 0.9 * step(d, 0.12)), 1.0);
        #include <colorspace_fragment>
        }`,
    });
    this.sky = new T.Points(g, this.skyMaterial);
    this.sky.frustumCulled = false;
    this.root.add(this.sky);
    this.nextRocket = 0.6;
    this.salvo = 0;
  }

  rocket() {
    const r = this.random;
    const z = -690 - r() * 60; // vor dem Himmel, hinter den Häusern
    const i = this.salvo++ % SALVOS;
    const x = 170 + r() * (W - 340);
    const y = 60 + r() * 230;
    this.starts[i].set(px(x, z), py(y, z), z, this.clock);
    const c = rgb(SKY[Math.floor(r() * 5)]);
    this.tints[i].set(c[0], c[1], c[2], 330 + r() * 230);
    if (this.flash.power < 0.3) this.lightUp(x, y, -330, c, 0.55);
  }

  lightUp(x, y, z, c, power) {
    this.flash.x = px(x, z);
    this.flash.y = py(y, z);
    this.flash.z = z;
    this.flash.power = power;
    this.uniforms.uFlashColor.value.fromArray(c);
  }

  // ---------- ein Bild ----------
  /** @param {{logic:object, looks:WeakMap, fx:object, signs:object[], t:number, calm:boolean}} state @param {number} dt */
  update({ logic, looks, fx, signs, t, calm }, dt) {
    this.clock += dt;
    for (const s of this.swarms) s.clear();
    this.texts.clear();
    for (const s of signs) if (s.spr) this.texts.put(s.spr, s.x, s.y);
    if (this.sky) {
      this.nextRocket -= dt;
      if (this.nextRocket <= 0) {
        this.nextRocket = 0.9 + this.random() * 1.6;
        this.rocket();
      }
      this.skyMaterial.uniforms.clock.value = this.clock;
    }
    for (const tr of logic.trays) this.tray.put(px(tr.x, Z_TARGET), py(tr.y, Z_TARGET), Z_TARGET, 0.1, 0, 0, scaleAt(Z_TARGET));
    for (const o of logic.targets) this.target(o, t);
    for (let i = 0; i < logic.bottles.length; i++) this.pose(logic.bottles[i], this.bottles[i], i, t, calm);
    this.fly(logic.corks, looks);
    this.showEffects(fx, calm);
    for (const s of this.swarms) s.show();

    const f = this.flash;
    f.power = Math.max(0, f.power - dt * 1.7);
    // kurzer Stoß beim Böller, wenige px; Schilder und Zahlen bleiben ruhig
    const shake = calm ? 0 : fx.shake * 12;
    const cx = Math.sin(this.clock * 71) * shake;
    const cy = CY + Math.cos(this.clock * 83) * shake;
    this.camera.position.set(cx, cy, D);
    this.uniforms.uFlash.value.set(f.x - cx, f.y - cy, f.z - D, (f.power * 3) / Math.PI);
  }

  target(o, t) {
    // Drei Tiefen, damit sich überschneidende Ziele sauber hintereinander liegen
    const z = o.tray ? Z_TARGET : Z_TARGET + 12 - (o.id % 3) * 40;
    const k = scaleAt(z);
    const x = px(o.x, z);
    const y = py(o.y, z);
    const ph = o.ph ?? 0;
    const sway = -Math.sin(t * 2 + ph) * 0.12;
    const s = k * (0.6 + 0.4 * Math.min(1, o.age * 5));
    const face = facing(x); // Vorderseite zur Kamera drehen, sonst sähe man außen am Bild die Flanken
    switch (o.kind) {
      case 'balloon':
      case 'goldBalloon':
        this.balloon.put(x, y, z, 0.06, Math.sin(t * 1.1 + ph) * 0.25 + face, sway, s, o.kind === 'balloon' ? BALLOON_COLORS[o.color % 5] : GOLD);
        this.string.put(x, y, z, 0, face, sway, s);
        return;
      case 'star':
        this.star.put(x, y, z, 0, face + Math.sin(t * 2.6 + ph) * 0.45, -o.rot, s * (1 + Math.sin(t * 8 + ph) * 0.06));
        this.sparkle.put(x, y, z - 26, 0, 0, 0, 92 * s, '#6b4a10');
        return;
      case 'clover': return this.clover.put(x, y, z, 0.1, face + Math.sin(t * 2.2 + ph) * 0.45, -Math.sin(o.rot) * 0.5, s);
      case 'glass': return this.glass.put(x, y, z, 0.12, 0, 0, k);
      case 'bomb': return this.bombAt(x, y, z, s, face + Math.sin(t * 1.4 + ph) * 0.18, -(o.rot * 0.3 - sway * 0.5), t, ph);
      case 'pig': return this.pigAt(o, x, y, z, s, face, t, ph);
      default:
    }
  }

  bombAt(x, y, z, s, turn, tilt, t, ph) {
    this.bomb.put(x, y, z, 0, turn, tilt, s);
    this.sparkle.put(x, y, z - 26, 0, 0, 0, 118 * s, '#8a2c1c'); // rötlicher Schein: Der dunkle Böller hebt sich so auch vor den Häusern ab
    const [c, d] = [Math.cos(tilt), Math.sin(tilt)];
    const fx = x + (28 * c - 61 * d) * s;
    const fy = y + (28 * d + 61 * c) * s;
    this.sparkle.put(fx, fy, z + 6, 0, 0, t * 9, (34 + Math.sin(t * 47 + ph) * 10) * s, '#ffb040');
    for (let i = 0; i < 4; i++) {
      const a = t * 20 + i * 1.7;
      this.scrap.put(fx + Math.cos(a) * 11, fy + Math.sin(a * 1.3) * 11, z + 8, a, a, a, 8, i % 2 ? GOLD : '#FF7A3D', 8, 1);
    }
  }

  pigAt(o, x, y, z, s, face, t, ph) {
    const nod = -Math.cos(o.age * o.freq + ph) * 0.18;
    const left = o.vx < 0;
    this.pig.put(x, y, z, 0, face + (left ? Math.PI + 0.42 : -0.42), left ? -nod : nod, s);
    m1.fromArray(this.pig.mesh.instanceMatrix.array, (this.pig.n - 1) * 16);
    const beat = Math.sin(t * 17 + ph) * 0.55;
    for (const w of WINGS) {
      m2.compose(w.at, q1.setFromEuler(e1.set(w.side * (0.55 + beat), 0, 0)), ONE);
      this.wing.putMatrix(m2.premultiply(m1));
    }
  }

  pose(b, o, i, t, calm) {
    const { group, cork, bang, luck } = o;
    const shiver = b.jam > 0 && !calm ? Math.sin(t * 60) * 3 : 0;
    const kick = calm ? 0 : b.recoil * b.recoil;
    group.position.set(b.x + shiver - W / 2, -kick * 3, 0);
    group.rotation.set(0, facing(group.position.x), -tiltOf(b.angle), 'ZYX');
    group.scale.set(1 + kick * 0.07, 1 - kick * 0.035, 1 + kick * 0.07); // Rückstoß staucht die Flasche kurz
    if (o.away !== b.away) {
      o.away = b.away;
      const role = b.away ? 'away' : 'body';
      for (const m of [o.body, cork]) {
        m.userData.role = role;
        m.material = this.materials[this.quality.name][role];
      }
    }
    const ready = b.jam <= 0 ? 1 - Math.min(1, b.reload / RELOAD) : 0;
    cork.visible = ready > 0.1;
    cork.position.y = BOTTLE_H - 16 + ready * 16;
    bang.visible = !calm && b.recoil > 0.62;
    bang.scale.setScalar(0.75 + (1 - b.recoil) * 1.6);
    bang.rotation.z = i;
    luck.visible = b.lucky > 0;
    if (luck.visible) {
      luck.position.x = b.x - W / 2;
      luck.rotation.z = calm ? 0 : -t * 0.6;
      luck.scale.setScalar(Math.min(1, b.lucky * 2));
    }
    if (b.aim) this.aim(b, this.players[i].color);
  }

  /** Zielpunkte: dieselbe Bahn wie trajectory() in logic.js, ohne Liste. */
  aim(b, color) {
    const a = clampAngle(b.aim.angle);
    const v = speedOf(b.aim.power);
    const m = muzzle(b.x, a);
    for (let j = 0; j < 12; j++) {
      const s = (j + 1) * 0.045;
      this.dot.put(m.x + Math.cos(a) * v * s - W / 2, BASE_Y - (m.y + Math.sin(a) * v * s + 0.5 * GRAVITY * s * s), Z_CORK, 0, 0, 0, 1.12 - j * 0.06, color);
    }
  }

  fly(corks, looks) {
    this.segments = 0;
    for (const c of corks) {
      const look = looks.get(c);
      this.cork.put(c.x - W / 2, BASE_Y - c.y, Z_CORK, 0.25, 0, -((look?.a0 ?? 0) + Math.PI / 2 + c.rot), 1);
      const n = Math.min(TRAIL, look?.trail.length ?? 0);
      if (n < 2) continue;
      // Luftschlange in Spielerfarbe: nach hinten schmaler, dahinter ein breiteres Band aus Tusche
      const { trail } = look;
      for (let i = 0; i < n; i++) {
        const a = trail[Math.max(0, i - 1)];
        const b = trail[Math.min(n - 1, i + 1)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        this.side.x[i] = (b[1] - a[1]) / l;
        this.side.y[i] = (b[0] - a[0]) / l;
      }
      this.band(trail, n, 3.6, Z_CORK - 26, rgb(INK));
      this.band(trail, n, 0, Z_CORK - 24, rgb(this.color[c.owner]));
    }
    const { ribbon, segments } = this;
    ribbon.visible = segments > 0;
    if (!segments) return;
    ribbon.geometry.setDrawRange(0, segments * 6);
    for (const a of [ribbon.geometry.attributes.position, ribbon.geometry.attributes.color]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, segments * 12);
      a.needsUpdate = true;
    }
  }

  band(trail, n, extra, z, c) {
    const pos = this.ribbon.geometry.attributes.position.array;
    const col = this.ribbon.geometry.attributes.color.array;
    const { x: sx, y: sy } = this.side;
    for (let i = 0; i < n - 1 && this.segments < SEGMENTS; i++) {
      let o = this.segments++ * 12;
      for (let e = 0; e < 4; e++, o += 3) {
        const j = i + (e === 2 || e === 3 ? 1 : 0);
        const q = j / (n - 1);
        const w = (8.5 * q + (q > 0 ? extra : 0)) * (e === 1 || e === 2 ? 1 : -1);
        pos[o] = trail[j][0] - W / 2 + sx[j] * w;
        pos[o + 1] = BASE_Y - trail[j][1] + sy[j] * w;
        pos[o + 2] = z;
        col[o] = c[0];
        col[o + 1] = c[1];
        col[o + 2] = c[2];
      }
    }
  }

  showEffects(fx, calm) {
    const k = scaleAt(Z_FX);
    for (const p of fx.list) {
      const a = p.life / p.max;
      const age = p.max - p.life;
      if (p.k === 'text') this.texts.put(p.spr, p.x, p.y, popScale(age, calm), Math.min(1, a * 2.5));
      else if (p.k === 'ring') this.ring.put(px(p.x, Z_FX), py(p.y, Z_FX), Z_FX, 0, 0, 0, (p.r0 + (1 - a) * (p.r1 - p.r0)) * k, p.c);
      else if (p.k === 'mark') this.mark.put(px(p.x, Z_FX + 6), py(p.y, Z_FX + 6), Z_FX + 6, 0, 0, 0, 44 * k * (age < 0.08 && !calm ? 0.75 + age * 3.1 : Math.min(1, a * 5)), p.c);
      else if (p.k === 'boom') {
        if (!p.lit) {
          p.lit = true;
          this.lightUp(p.x, p.y, 120, BOOM_LIGHT, 1);
        }
        const s = (0.5 + Math.min(1, age / 0.12) * 0.55) * Math.min(1, a * 6);
        this.burst.put(px(p.x, Z_FX), py(p.y, Z_FX), Z_FX, 0, 0, calm ? 0 : -age * 0.6, k * s);
        this.texts.put(this.boomText ?? (this.boomText = this.texts.sprite(TEXTS.boom, '#FFF4DC', 60)), p.x, p.y, s, 1);
      } else if (p.k === 'smoke') {
        const z = p.y > 560 ? 62 : Z_FX - 20; // Rauch an Flasche und Theke liegt vorn
        this.puff.put(px(p.x, z), py(p.y, z), z, age, p.r, age * 0.8, ((p.r * (1.3 - a * 0.4)) / 40) * scaleAt(z) * Math.min(1, a * 3));
      } else if (p.k === 'shred') this.scrap.put(p.x - W / 2, BASE_Y - p.y, 40, p.rot, p.rot * 0.7, p.rot, 11 * Math.min(1, a * 3), p.c, 7, 1);
    }
    // Schnipsel: dieselben Bahnen wie in 2D, dazu trudeln sie im Raum
    for (const b of fx.bits.list) {
      const age = Math.max(0, fx.t - b.t0);
      if (age > BITS_LIFE) continue;
      const z = Z_FX + 20 + b.vr * 9;
      const s = 1.35 * scaleAt(z) * Math.min(1, (BITS_LIFE - age) * 5);
      const r = b.rot + b.vr * age * 0.5;
      this.scrap.put(px(b.x + b.vx * age, z), py(b.y + b.vy * age + 520 * age * age, z), z, r + b.vr * age * 0.3, b.vr * age * 0.6, r, b.w * s, b.color, b.h * s, 1);
    }
  }

  // ---------- Stufe wechseln, aufräumen ----------
  /** Alles auf die Materialien einer (schon vorbereiteten) Stufe umstellen. */
  use(q) {
    const set = this.makeMaterials(q);
    this.quality = q;
    this.root.traverse((o) => { if (o.userData.role) o.material = set[o.userData.role]; });
    this.sun.castShadow = q.shadow > 0;
    this.halo.visible = q.rim;
  }

  dispose() {
    this.root.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    this.sun?.dispose();
    this.texts.dispose();
    for (const t of this.textures) t.dispose();
    for (const set of Object.values(this.materials)) for (const m of Object.values(set)) m.dispose();
    for (const m of [this.glowMaterial, this.sparkMaterial, this.ribbonMaterial, this.skyMaterial, this.depthMaterial]) m?.dispose();
  }
}
const BOOM_LIGHT = [1, 0.62, 0.25];
