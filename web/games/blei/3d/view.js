// 3D-Bühne beim Bleigießen: verbindet Spiel (tv.js) und Tisch (scene.js). Kümmert sich um die WebGL-Fläche, die Kamera,
// die Haltung der Figur und darum, dass am Ende alles wieder freigegeben ist.
//
// Vorderansicht: Figur und Bildebene sind genau parallel, und die Kamera steht mittig vor der Figur; wo sie im Bild
// erscheint, regelt nur der verschobene Bildausschnitt. Damit deckt sich ihr Umriss mit der 2D-Figur auf den Handys.
import * as T from '../../../vendor/three.module.min.js';
import '../../golf/3d/shadows.js';
import { castSteps } from './cast.js';
import { METALS } from '../shape.js';
import { matcap } from './looks.js';
import { BOWL_X, CANDLES, FIGURE_SCALE, Kitchen, LAMP, POUR, ease } from './scene.js';
import { calm, openSurface, renderWidth } from './support.js';

export const STAGE = { w: 1920, h: 992 }; // Bühne unter der Kopfleiste
const DIST = 1600; // Kamera → Figur; 1 Welteinheit = 1 px auf dieser Entfernung
const HOME = { x: 376, y: 432, size: 1 }; // Teller in der Schreibrunde
const HOME_Y = 350; // … und seine Höhe über dem Tisch
const LEAN = 0.08; // Blick von oben auf den Teller (rad)
const POUR_SHOT = { x: BOWL_X, y: 318, z: 0, lean: 0.37, tilt: 0.05, cx: 960, cy: 478 }; // tilt < lean: Senkrechtes bleibt trotz Blick von oben senkrecht
const HOVER = { y: 396, size: 0.66 }; // Figur über der Schüssel
const PAN = 0.7; // s: Die Kamera schwenkt zum Teller voraus …
const FLIGHT = 1.15; // … und die Figur kommt von links hinterher (nie hinter der Schrift durch)
const RETURN = 0.55; // s zurück zur Schüssel
const SLIDE = 0.55; // s, wenn der Teller zwischen zwei Ansichten umzieht
export const SWING = (25 * Math.PI) / 180;
const SLICE_MS = 3; // so viel Formberechnung je Bild
const STILL_FPS = 12; // steht die Figur, züngelt nur noch die Flamme

/** Schwenk in der Schreibrunde (rad): erst Ruhe von vorn, dann abwechselnd nach rechts und links und immer wieder zurück. */
export function swing(t) {
  const u = t % 15;
  const bow = (a) => { const x = (u - a) / 5; return x > 0 && x < 1 ? Math.sin(Math.PI * x) ** 2 : 0; };
  return SWING * (bow(2.5) - bow(10));
}

const mix = (a, b, k) => a + (b - a) * k;

export class BleiView {
  /** @param {{season:boolean, perf:object, onLost:()=>void}} o */
  constructor({ season, perf, onLost }) {
    this.perf = perf;
    const surface = openSurface();
    if (!surface) throw new Error('kein WebGL 2');
    this.canvas = surface.canvas;
    this.canvas.className = 'blei-gl';
    this.lost = (e) => {
      e.preventDefault();
      onLost();
    };
    this.canvas.addEventListener('webglcontextlost', this.lost);
    const r = (this.renderer = new T.WebGLRenderer({ ...surface, antialias: true }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap;
    this.kitchen = new Kitchen(season);
    this.camera = new T.PerspectiveCamera((2 * Math.atan(STAGE.h / 2 / DIST) * 180) / Math.PI, STAGE.w / STAGE.h, 300, 5200);
    this.metals = new Map(); // Metallsorte → Material
    this.casts = new Map(); // Seed → { steps, mesh, depth }
    this.heat = { value: 0 };
    this.mode = null;
    this.dirty = true;
    this.at = { ...HOME };
    this.goal = { ...HOME };
    this.gone = false;
  }

  /** Shader übersetzen und Texturen laden, solange noch niemand hinsieht. @returns {Promise<void>} */
  async warmUp() {
    const bead = new T.IcosahedronGeometry(1);
    const beads = METALS.map((m) => new T.Mesh(bead, this.metal(m)));
    beads.forEach((b) => b.position.set(BOWL_X, 400, 0));
    this.kitchen.root.add(...beads);
    this.compiling = this.renderer.compileAsync(this.kitchen.root, this.camera);
    await this.compiling;
    this.compiling = null;
    if (this.gone) return this.free();
    this.enter('pour', null, 0);
    this.pace = 1;
    this.back = 0;
    this.draw(1.2); // einmal alles auf einmal: Strahl, Spritzer und Dampf
    this.kitchen.root.remove(...beads);
    bead.dispose();
    this.mode = null;
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    if (!this.compiling) this.free(); // sonst räumt warmUp auf – three.js fragt bis dahin noch nach seinen Programmen
  }

  free() {
    for (const c of this.casts.values()) this.drop(c);
    this.casts.clear();
    for (const m of this.metals.values()) {
      m.matcap.dispose();
      m.dispose();
    }
    this.metals.clear();
    this.kitchen.dispose();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss(); // Grafikspeicher sofort zurückgeben
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 1;
  }

  // ---------- Figuren ----------
  drop(c) {
    c.mesh?.removeFromParent();
    c.mesh?.geometry.dispose();
  }

  metal(m) {
    let mat = this.metals.get(m.key);
    if (!mat) {
      mat = new T.MeshMatcapMaterial({ matcap: matcap(m), side: T.DoubleSide });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uHeat = this.heat;
        shader.fragmentShader = shader.fragmentShader
          .replace('uniform vec3 diffuse;', 'uniform vec3 diffuse;\nuniform float uHeat;')
          .replace('#include <opaque_fragment>', `
            float shade = dot(outgoingLight, vec3(0.333));
            vec3 hot = mix(vec3(0.62, 0.05, 0.0), vec3(1.0, 0.36, 0.05), smoothstep(0.1, 0.8, abs(normal.z)));
            hot = mix(hot, vec3(1.0, 0.86, 0.5), smoothstep(0.25, 1.0, uHeat) * smoothstep(0.45, 1.0, abs(normal.z)) * 0.75);
            outgoingLight = mix(outgoingLight, hot * (0.7 + shade * 0.9), smoothstep(0.0, 0.6, uHeat));
            #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => 'blei-metall';
      this.metals.set(m.key, mat);
    }
    return mat;
  }

  /** Figur vormerken: Sie entsteht scheibchenweise in den nächsten Bildern. */
  prepare(seed) {
    let c = this.casts.get(seed);
    if (!c) this.casts.set(seed, (c = { seed, steps: castSteps(seed), mesh: null, depth: 0 }));
    return c;
  }

  /** Ein paar Rechenschritte; budget Infinity = fertig rechnen. */
  work(c, budget = SLICE_MS) {
    const t0 = performance.now();
    while (!c.mesh) {
      const s = c.steps.next();
      if (s.done) this.build(c, s.value);
      else if (performance.now() - t0 >= budget) return;
    }
  }

  build(c, shape) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(shape.position, 3));
    g.setAttribute('normal', new T.BufferAttribute(shape.normal, 3));
    g.setIndex(new T.BufferAttribute(shape.index, 1));
    c.mesh = new T.Mesh(g, this.metal(shape.metal));
    c.mesh.castShadow = true;
    c.mesh.visible = false;
    c.color = shape.metal.body;
    c.depth = shape.depth;
    c.steps = null;
    this.kitchen.root.add(c.mesh);
  }

  /** Fertige Figur holen; notfalls wird sie jetzt zu Ende gerechnet. */
  figure(seed) {
    const c = this.prepare(seed);
    this.work(c, Infinity);
    return c;
  }

  // ---------- Ansichten ----------
  enter(mode, seed, clock) {
    if (this.current !== seed) this.previous = this.current;
    this.current = seed;
    for (const [key, c] of this.casts) {
      if (key === seed || key === this.previous || !c.mesh) continue;
      this.drop(c);
      this.casts.delete(key);
    }
    this.mode = mode;
    this.since = clock;
    this.dirty = true;
  }

  /** Guss über der Schüssel. lasts: so viele s bleiben noch bis zur Schreibrunde. */
  pour(seed, clock, lasts = POUR.END) {
    const far = this.mode === 'write' || this.mode === 'still';
    this.enter('pour', seed, clock);
    this.prepare(seed);
    this.pace = Math.max(1, POUR.END / Math.max(0.5, lasts));
    this.back = far ? 1 : 0;
  }

  /**
   * Figur auf dem Teller. @param {{x:number,y:number,size:number}} place Mitte in Bühnen-px, Größe (1 = Teller 560 breit)
   * @param {boolean} sway langsam schwenken (Schreibrunde) oder stillstehen (wo gelesen wird)
   */
  serve(seed, clock, place, sway) {
    const flies = this.mode === 'pour' && this.current === seed;
    const slides = !flies && this.current === seed && this.mode !== null;
    this.turnFrom = slides ? this.turn ?? 0 : 0;
    this.from = slides ? { ...this.at } : { ...place };
    this.goal = { ...place };
    this.pourClock = flies ? this.pourTime(clock) : null;
    this.enter(sway ? 'write' : 'still', seed, clock);
  }

  pourTime(clock) {
    return Math.max(0, clock - this.since) * this.pace;
  }

  // ---------- Bild ----------
  /** @param {number} clock Spieluhr in s (steht in der Pause) */
  draw(clock) {
    for (const c of this.casts.values()) if (!c.mesh) { this.work(c); break; }
    if (!this.mode || this.gone) return;
    const quiet = calm();
    const age = clock - this.since;
    const moving = !quiet && (this.mode !== 'still' || age < Math.max(FLIGHT, SLIDE) + 0.1);
    const w = renderWidth(this.perf, STAGE.w);
    const h = Math.round((w * STAGE.h) / STAGE.w);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.renderer.setSize(w, h, false);
      this.dirty = true;
    }
    if (!moving && !this.dirty && (quiet || Math.abs(clock - (this.drawnAt ?? 0)) < 1 / STILL_FPS)) return;
    this.pose(clock, quiet);
    this.kitchen.flicker(quiet ? 0 : clock);
    this.kitchen.puffScale.value = (h / STAGE.h) * DIST;
    this.renderer.shadowMap.autoUpdate = moving || this.dirty || this.settling;
    this.settling = moving; // nach der letzten Bewegung noch ein Schattenbild
    this.renderer.render(this.kitchen.root, this.camera);
    this.dirty = false;
    this.drawnAt = clock;
  }

  pose(clock, quiet) {
    const k = this.kitchen;
    const age = clock - this.since;
    const c = this.mode === 'pour' ? this.casts.get(this.current) : this.figure(this.current);
    const old = this.casts.get(this.previous);
    let near; // 0 = an der Schüssel, 1 = am Teller
    let t; // Zeit des Gusses
    this.turn = 0;
    if (this.mode === 'pour') {
      near = quiet ? 0 : this.back * (1 - ease(age / RETURN));
      t = quiet ? POUR.END + 9 : this.pourTime(clock);
      this.at = { ...this.goal };
      if (c && (quiet || t > POUR.rise)) this.figure(this.current);
      if (c?.color) k.melt.uColor.value.set(c.color);
    } else {
      const slide = quiet ? 1 : ease(age / SLIDE);
      this.at = { x: mix(this.from.x, this.goal.x, slide), y: mix(this.from.y, this.goal.y, slide), size: mix(this.from.size, this.goal.size, slide) };
      near = quiet || this.pourClock === null ? 1 : ease(age / PAN);
      t = this.pourClock === null ? 99 : this.pourClock + age;
      if (!quiet) this.turn = this.mode === 'write' ? swing(this.pourClock === null ? age + 1.4 : age) + this.turnFrom * (1 - slide) : this.turnFrom * (1 - slide);
    }
    for (const x of this.casts.values()) if (x.mesh) x.mesh.visible = false;
    k.basin.visible = near < 0.999;
    k.pour(t, clock);

    // Teller: Mitte der Figur liegt immer in derselben Bildebene, nur an anderer Stelle
    const spot = new T.Vector3(this.at.x - HOME.x, HOME_Y + (HOME.y - this.at.y) * Math.cos(LEAN), -(HOME.y - this.at.y) * Math.sin(LEAN));
    const lying = this.mode === 'pour' ? old : c;
    k.posePlate(spot, this.at.size, LEAN, this.turn, Math.max(17, (lying?.depth ?? 0) * FIGURE_SCALE + 3));
    k.pivot.visible = k.foot.visible = k.pole.visible = near > 0.001;

    this.poseCamera(near, spot);
    // Flackerndes Licht; wo gelesen wird, klingt es aus, damit neben dem Text wirklich nichts mehr zuckt
    const flicker = quiet ? 0 : this.mode === 'still' ? 1 - ease(age / FLIGHT) : 1;
    k.candle.intensity = LAMP * (1 + flicker * (0.035 * Math.sin(clock * 7.3) + 0.03 * Math.sin(clock * 11.9 + 1)));

    this.heat.value = 0;
    if (this.mode === 'pour') {
      if (old?.mesh && near > 0.001) this.lay(old, 1, null);
      if (c?.mesh && t > POUR.rise) this.lay(c, 0, t);
    } else this.lay(c, this.pourClock === null || quiet ? 1 : ease((age - 0.05) / (FLIGHT - 0.05)), t);
  }

  /** Figur zwischen Schüssel (0) und Teller (1) halten. */
  lay(c, near, t) {
    const { mesh } = c;
    const { dish } = this.kitchen;
    mesh.visible = true;
    const q = dish.getWorldQuaternion(new T.Quaternion());
    const size = FIGURE_SCALE * this.at.size;
    mesh.position.copy(this.kitchen.pivot.position);
    mesh.quaternion.copy(q);
    mesh.scale.setScalar(size);
    if (near >= 1) return;
    const up = ease((t - POUR.rise) / (POUR.up - POUR.rise));
    const face = ease((t - POUR.rise - 0.12) / (POUR.up - POUR.rise));
    const hover = new T.Vector3(BOWL_X, mix(70, HOVER.y, up) + 5 * Math.sin(t * 3) * up, 6);
    const pose = new T.Quaternion().setFromEuler(new T.Euler(mix(-1.45, -POUR_SHOT.tilt, face), (1 - face) * -0.9, (1 - face) * 0.8, 'XYZ'));
    // Flug im Bogen, zum Schluss sanft aufsetzen
    mesh.position.lerpVectors(hover, this.kitchen.pivot.position, near);
    mesh.position.y += Math.sin(Math.PI * near) * 70;
    mesh.position.z += Math.sin(Math.PI * near) * 150;
    mesh.quaternion.slerpQuaternions(pose, q, near);
    mesh.scale.setScalar(FIGURE_SCALE * mix(HOVER.size * (0.62 + 0.38 * up), this.at.size, near));
    this.heat.value = (1 - ease((t - POUR.rise - 0.15) / 1.0)) * (1 - near);
  }

  poseCamera(near, spot) {
    const lean = mix(POUR_SHOT.lean, LEAN, near);
    const cx = mix(POUR_SHOT.cx, this.at.x, near);
    const cy = mix(POUR_SHOT.cy, this.at.y, near);
    const x = mix(POUR_SHOT.x, spot.x, near);
    const y = mix(POUR_SHOT.y, spot.y, near);
    const z = mix(POUR_SHOT.z, spot.z, near);
    const dist = DIST + Math.sin(Math.PI * near) * 160;
    this.camera.position.set(x, y + Math.sin(lean) * dist, z + Math.cos(lean) * dist);
    const tilt = mix(POUR_SHOT.tilt, LEAN, near);
    this.camera.rotation.set(-tilt, 0, 0);
    const down = Math.tan(lean - tilt) * DIST;
    this.camera.setViewOffset(STAGE.w, STAGE.h, STAGE.w / 2 - cx, STAGE.h / 2 - cy + down, STAGE.w, STAGE.h);
    this.camera.updateMatrixWorld();
    this.kitchen.aimLight(mix(CANDLES[0], CANDLES[1], near), x, mix(220, spot.y, near));
  }
}
