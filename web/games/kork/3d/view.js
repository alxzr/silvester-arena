// 3D-Bühne für Korkenknall: verbindet Spiel (tv.js) und Szene (scene.js). Kümmert sich um die WebGL-Fläche, den Aufbau in
// kleinen Schritten, die Grafikstufe, die Namensschilder über dem Bild und darum, dass am Ende alles wieder freigegeben ist.
import * as T from '../../../vendor/three.module.min.js';
import { W } from '../logic.js';
import { signYear, TAG_Y } from '../render.js';
import { SCENE_TOP, makeNameTag } from '../../kit/bits.js';
import { CH, KorkScene } from './scene.js';
import { closeSurface, qualityFor, renderWidth } from './support.js';

const COMPILE_FRAMES = 120; // länger wartet das Vorbereiten nicht auf fertige Shader
const WARM_BATCH = 4;

export class KorkView {
  /** @param {{surface:{canvas:HTMLCanvasElement, context:WebGL2RenderingContext}, players:object[], season:boolean, perf:object, onLost:()=>void}} o */
  constructor({ surface, players, season, perf, onLost }) {
    Object.assign(this, { surface, canvas: surface.canvas, players, perf });
    this.quality = qualityFor(perf);
    if (!this.quality) throw new Error('Sparmodus');
    this.canvas.className = 'kork-gl';
    this.lost = (e) => {
      e.preventDefault();
      onLost();
    };
    this.canvas.addEventListener('webglcontextlost', this.lost);
    const r = (this.renderer = new T.WebGLRenderer({ ...surface, antialias: true }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap; // mit eigenem Weichzeichner, siehe golf/3d/shadows.js
    r.setPixelRatio(1);
    this.fit();
    this.scene = new KorkScene({ players, season, year: signYear(), quality: this.quality, width: this.canvas.width });
    this.steps = this.work();
    this.tags = null;
    this.dirty = true;
  }

  fit() {
    const w = renderWidth(this.quality, this.perf, W);
    const h = Math.round((w * CH) / W);
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.renderer.setSize(w, h, false);
    if (this.scene) this.scene.pointScale.value = w / W;
    this.dirty = true;
  }

  // ---------- Aufbau ----------
  /** So viel bauen, wie in budget ms passt. @returns {boolean} fertig? */
  build(budget) {
    const end = performance.now() + budget;
    while (this.steps && performance.now() < end) {
      const s = this.steps.next();
      if (s.done) this.steps = null;
      else if (s.value === 'wait') break; // die Grafikkarte übersetzt nebenher
    }
    return !this.steps;
  }

  /** Bauen, dann alles an die Grafikkarte geben, was sonst mitten im Spiel zum ersten Mal vorkäme. */
  *work() {
    const { renderer: r, scene } = this;
    yield* scene.build();
    for (const t of scene.textures) {
      r.initTexture(t);
      yield;
    }
    yield* this.compile(scene.quality);
    // Netze hochladen und jedes Programm einmal benutzen: ein paar Teile je Schritt, in ein winziges Bild
    const all = this.drawables();
    const shown = all.map((o) => o.visible);
    const view = r.getViewport(new T.Vector4());
    for (const s of scene.swarms) s.mesh.count = 1;
    scene.texts.geometry.instanceCount = 1;
    for (let i = 0; i < all.length; i += WARM_BATCH) {
      all.forEach((o, k) => { o.visible = k >= i && k < i + WARM_BATCH; });
      r.setViewport(0, 0, 2, 2);
      r.render(scene.root, scene.camera);
      yield;
    }
    r.setViewport(view);
    for (const o of all) o.visible = true;
    r.render(scene.root, scene.camera); // einmal wirklich alles in voller Größe
    all.forEach((o, k) => { o.visible = shown[k]; });
    yield;
  }

  drawables() {
    const list = [];
    this.scene.root.traverse((o) => { if (o.geometry) list.push(o); });
    return list;
  }

  /** Shader einer Stufe übersetzen, ohne am Bild etwas zu ändern. */
  *compile(q) {
    const { renderer: r, scene } = this;
    const set = scene.makeMaterials(q);
    const { programs } = r.info;
    for (const o of this.drawables()) {
      const before = programs.length;
      const [now, sun] = [o.material, scene.sun.castShadow];
      if (o.userData.role) o.material = set[o.userData.role];
      scene.sun.castShadow = q.shadow > 0;
      r.compile(o, scene.camera, scene.root);
      o.material = now;
      scene.sun.castShadow = sun;
      if (programs.length > before) yield;
    }
    for (let k = 0; k < COMPILE_FRAMES && !programs.every((p) => p.isReady()); k++) yield 'wait';
  }

  /** @param {HTMLElement} host Ebene fürs Bild @param {HTMLElement} overlay Ebene für die Namen */
  attach(host, overlay) {
    host.append(this.canvas);
    const k = this.perf.resolution?.({ scaled: false }) ?? 1;
    // Je Spieler alle drei Fassungen fertig: Wechselt die Krone, wird nur umgeschaltet
    this.tags = this.players.map((p) => {
      const kinds = {};
      for (const [name, marks] of [['plain', []], ['crown', ['crown']], ['off', ['off']]]) {
        const t = makeNameTag(p.name, p.color, k, { marks, size: 32 });
        t.c.className = 'kork-tag';
        t.c.style.width = `${t.w}px`;
        t.c.style.height = `${t.h}px`;
        t.c.style.visibility = 'hidden';
        overlay.append(t.c);
        kinds[name] = t;
      }
      return { kinds, shown: null };
    });
    this.dirty = true;
  }

  /** Namensschild von Flasche i zeigen: plain | crown | off. @returns {{w:number, ay:number}} */
  nameTag(i, kind, x) {
    const tag = this.tags[i];
    const t = tag.kinds[kind];
    if (tag.shown !== kind) {
      if (tag.shown) tag.kinds[tag.shown].c.style.visibility = 'hidden';
      tag.shown = kind;
      t.c.style.left = `${x - t.ax}px`;
      t.c.style.top = `${TAG_Y + SCENE_TOP - t.ay}px`;
      t.c.style.opacity = kind === 'off' ? '0.55' : '1';
      t.c.style.visibility = 'visible';
    }
    return t;
  }

  // ---------- Bild ----------
  /**
   * @param {object} state siehe KorkScene.update @param {number} dt 0 in der Pause: Dann steht das Bild, ohne neu zu rechnen
   * @param {boolean} quiet Gerade zielt niemand und kein Korken fliegt: Jetzt darf die Stufe wechseln
   */
  draw(state, dt, quiet) {
    this.follow(quiet);
    this.fit();
    if (!dt && !this.dirty) return;
    this.dirty = false;
    this.scene.update(state, dt);
    this.scene.texts.show(this.renderer);
    this.renderer.render(this.scene.root, this.scene.camera);
  }

  /**
   * Automatik hat eine Stufe zurückgenommen: Die neuen Shader entstehen nebenher, umgeschaltet wird erst in einem ruhigen
   * Moment. Fläche und Netze bleiben, darum stockt dabei nichts. So lange misst die Automatik nicht weiter.
   */
  follow(quiet) {
    const want = qualityFor(this.perf);
    if (!want || want === this.quality) return;
    this.perf.pause?.();
    if (this.next !== want) {
      this.next = want;
      this.job = this.compile(want);
    }
    if (this.job) {
      if (this.job.next().done) this.job = null;
      return;
    }
    if (!quiet) return;
    const old = this.scene.materials[this.quality.name];
    this.quality = want;
    this.scene.use(want);
    for (const m of Object.values(old)) m.dispose();
    delete this.scene.materials[Object.keys(this.scene.materials).find((k) => this.scene.materials[k] === old)];
    if (!want.shadow) {
      this.scene.sun.shadow.map?.dispose();
      this.scene.sun.shadow.map = null;
    }
    this.next = null;
    this.dirty = true;
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.steps = this.job = null;
    for (const t of this.tags ?? []) for (const k of Object.values(t.kinds)) k.c.remove();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.scene.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    closeSurface(this.surface);
  }
}
