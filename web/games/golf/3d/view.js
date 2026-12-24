// 3D-Bühne des Minigolfs: verbindet Spiel (tv.js) und Szene (scene.js). Kümmert sich um die WebGL-Fläche, die
// Grafikstufe, die Papierschilder über dem Bild und darum, dass am Ende alles wieder freigegeben ist.
import * as T from '../../../vendor/three.module.min.js';
import { zoneAt } from '../physics.js';
import { PLATE_H, PLATE_W, aimLength, AIM_DOTS, drawPlate, firstWallDistance, makeNameTag, makeTag, placePowerPlate } from '../render.js';
import { BALL_VIEW_R } from './actors.js';
import { placeTag } from './labels.js';
import { Pool } from './pool.js';
import { GolfScene, Sun } from './scene.js';
import './shadows.js';
import { STANDARD, openSurface, qualityFor, renderWidth } from './support.js';

const MARGIN = { top: 26, bottom: 92, side: 44 }; // unten steht das Bahnschild
const COMPILE_FRAMES = 120; // länger wartet das Vorbereiten nicht auf fertige Shader
const FOLLOW_AFTER_S = 1.2; // so lange bleibt die Kamera nach dem Einlochen am Loch

/**
 * Wohin die Kamera schaut: auf den rollenden Ball. Rollen mehrere, auf ihre Mitte nach Tempo gewichtet – so wandert der
 * Blick beim Stoß ohne Sprung vom einen zum anderen. @returns {number[]|null} [x, y, eng] siehe GolfScene.moveCamera
 */
export function focusOf(balls) {
  let one = null;
  let n = 0;
  let sum = 0;
  let x = 0;
  let y = 0;
  let spread = 0;
  for (const { ball: b } of balls) {
    if (!b.moving) continue;
    const w = Math.hypot(b.vx, b.vy) + 1;
    if (one) spread = Math.max(spread, Math.hypot(b.x - one.x, b.y - one.y));
    one = one ?? b;
    n++;
    sum += w;
    x += b.x * w;
    y += b.y * w;
  }
  if (n < 2) return one && [one.x, one.y, 1];
  return [x / sum, y / sum, Math.max(0.35, 1 - spread / 1100)];
}

export class View3d {
  /**
   * @param {{host?:HTMLElement, overlay?:HTMLElement, players:{id:string,name:string,color:string}[], season:boolean,
   *   perf:object, isEco:()=>boolean, onLost:()=>void, standard?:string}} o  host: Ebene fürs Bild, overlay: Ebene für die
   *   Schilder (beide auch später per attach()), standard: Grafikstufe, solange nichts sparen will (Vorgabe STANDARD; die Mess-App setzt sie selbst)
   */
  constructor(o) {
    Object.assign(this, { standard: STANDARD, ...o });
    this.labels = {};
    this.images = {};
    this.trails = {}; // id → letzte Punkte des rollenden Balls
    this.sinking = {};
    this.openRenderer(this.wantedQuality());
    this.perf.wantExtras?.(this.standard !== 'mittel'); // mehr als „mittel“ ist Kür: fällt zuerst weg
  }

  /** Bild und Schilder ins Dokument hängen. Vorbereiten lässt sich eine Bahn schon vorher. */
  attach(host, overlay) {
    Object.assign(this, { host, overlay });
    host.append(this.canvas);
  }

  wantedQuality() {
    return qualityFor(this.perf, this.isEco(), this.standard);
  }

  // ---------- WebGL-Fläche ----------
  openRenderer(quality) {
    const surface = openSurface(quality);
    if (!surface) throw new Error('kein WebGL 2');
    this.quality = quality;
    this.canvas = surface.canvas;
    this.canvas.className = 'course gl';
    this.lost = (e) => {
      e.preventDefault();
      this.onLost();
    };
    this.canvas.addEventListener('webglcontextlost', this.lost);
    const r = (this.renderer = new T.WebGLRenderer({ ...surface, antialias: quality.aa }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap; // mit eigenem Weichzeichner, siehe shadows.js
    r.shadowMap.autoUpdate = quality.live;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    this.pool = new Pool(quality);
    this.sun = new Sun(quality.shadow);
    this.host?.append(this.canvas);
  }

  closeRenderer() {
    this.dropJob();
    this.scene?.dispose();
    this.scene = null;
    this.pool.dispose();
    this.sun.dispose();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss(); // Grafikspeicher sofort zurückgeben, nicht erst beim Aufräumen des Browsers
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 1;
  }

  dispose() {
    this.perf.wantExtras?.(false);
    this.closeRenderer();
    for (const l of Object.values(this.labels)) l.root.remove();
    this.plate?.remove();
    this.labels = {};
    this.plate = null;
  }

  /**
   * Sparmodus oder Automatik haben umgeschaltet: neue Fläche (Kantenglättung steht beim Anlegen fest), Bahn neu bauen.
   * Das hält das Bild kurz an – deshalb nie, solange ein Ball rollt oder fällt oder jemand zielt. Die Automatik misst
   * so lange nicht weiter, sonst stufte sie wegen der alten Stufe gleich noch einmal ab.
   */
  matchQuality(busy) {
    const q = this.wantedQuality();
    if (q === this.quality) return;
    if (busy) return void this.perf.pause?.();
    this.closeRenderer();
    this.openRenderer(q);
    if (this.course) this.setCourse(this.course, this.no);
  }

  // ---------- Bahn ----------
  newScene(course, no, staged = false) {
    this.pool.begin();
    return new GolfScene(course, { no, season: this.season, players: this.players, pool: this.pool, sun: this.sun, quality: this.quality, staged });
  }

  /** Bahn auf einen Schlag bauen und zeigen (hält das Bild an; im Spielfluss gibt es dafür prepare() und show()). */
  setCourse(course, no) {
    this.dropJob();
    this.swap(this.newScene(course, no), course, no);
  }

  /**
   * Bahn in kleinen Schritten vorbereiten: ein Aufruf je Bild, bis true zurückkommt. Solange liegen zwei Szenen im
   * Speicher, show() räumt die alte weg. Ist eine andere Bahn zu sehen, muss danach im selben Bild draw() folgen
   * (das Vorbereiten malt über die Fläche).
   */
  prepare(course, no, W, H) {
    if (this.scene && this.course === course && this.no === no) return true;
    if (this.job?.course !== course || this.job.no !== no) {
      this.dropJob();
      this.job = { course, no, scene: this.newScene(course, no, true), done: false };
      this.job.steps = this.work(this.job.scene, W, H);
    }
    if (this.job.done) return true;
    this.perf.pause?.(); // diese Bilder sagen nichts darüber, wie flüssig das Spiel läuft
    this.job.done = this.job.steps.next().done;
    return this.job.done;
  }

  /** Vorbereitete Bahn zeigen. */
  show() {
    const { scene, course, no } = this.job;
    this.job = null;
    scene.takeSun();
    this.swap(scene, course, no);
    this.perf.pause?.();
  }

  dropJob() {
    this.job?.scene.dispose();
    this.job = null;
  }

  /** Bauen, dann alles an die Grafikkarte geben, was sonst das erste Bild aufhielte: Texturen, Shader, Netze. */
  *work(scene, W, H) {
    yield* scene.build(this.players);
    yield;
    const r = this.renderer;
    const things = [];
    const textures = new Set();
    scene.root.traverse((o) => {
      if (!o.material) return;
      things.push(o);
      for (const key of ['map', 'normalMap', 'envMap']) if (o.material[key]) textures.add(o.material[key]);
    });
    for (const texture of textures) {
      r.initTexture(texture);
      yield;
    }
    const { programs } = r.info;
    for (const o of things) {
      const before = programs.length;
      this.lit(scene, () => r.compile(o, scene.camera, scene.root));
      if (programs.length > before) yield;
    }
    // übersetzt wird nebenher; nachfragen kostet nichts, benutzen hielte an
    for (let k = 0; k < COMPILE_FRAMES && !programs.every((p) => p.isReady()); k++) yield;
    scene.fit(W, H, MARGIN);
    this.lit(scene, () => {
      const view = r.getViewport(new T.Vector4());
      r.setViewport(0, 0, 1, 1);
      r.render(scene.root, scene.camera);
      r.setViewport(view);
      r.shadowMap.needsUpdate = true;
    });
  }

  /** fn mit der Sonne in dieser Szene ausführen; danach scheint sie wieder auf die sichtbare Bahn. */
  lit(scene, fn) {
    scene.takeSun();
    fn();
    this.scene?.takeSun();
  }

  swap(scene, course, no) {
    const old = this.scene;
    Object.assign(this, { scene, course, no });
    old?.dispose();
    this.pool.sweep();
    this.renderer.renderLists.dispose();
    this.renderer.shadowMap.needsUpdate = true;
    this.trails = {};
    this.sinking = {};
    this.spots = {};
    this.plateSpot = null;
  }

  // ---------- Ereignisse aus der Physik ----------
  /** @param {string} e Ereignis aus step() @param {string} id @param {object} ball @param {number} t */
  event(e, id, ball, t) {
    const s = this.scene;
    if (!s || !ball) return;
    const lively = !this.calm;
    const bits = s.actors.bits;
    if (e === 'kick' || e === 'bump') s.kick(ball.x, ball.y, t);
    if (e === 'water') {
      const at = ball.splashAt ?? [ball.x, ball.y];
      s.actors.ripple(at[0], at[1], t, { sunkIn: 9 });
      if (lively) bits.add(at[0], at[1], t, { n: 26, colors: ['#cfeaff', '#8fd0f5'], spread: 120, up: 260, size: 5, life: 0.8 });
      this.trails[id] = [];
    }
    if (e === 'sunk') {
      this.sinking[id] = { t0: t, from: [ball.x, ball.y] };
      s.actors.ripple(s.course.hole[0], s.course.hole[1], t, { color: '#fff4dc' });
    }
    if (e === 'wall' && lively && s.world.railSnow && ball.hit > 160) {
      bits.add(ball.x, ball.y, t, { n: Math.min(12, Math.round(ball.hit / 60)), colors: ['#ffffff'], spread: 90, up: 130, size: 4.5, life: 0.7, y0: 24 });
    }
  }

  /** Zwei Bälle prallen aufeinander: heller Ring, dazu ein paar Schnipsel. */
  spark(x, y, colors, strength, t) {
    const a = this.scene?.actors;
    if (!a) return;
    a.ripple(x, y, t, { color: '#ffffff' });
    if (!this.calm) a.bits.add(x, y, t, { n: Math.round(5 + 9 * strength), colors, spread: 70 + 90 * strength, up: 110 + 110 * strength, size: 5.5, life: 0.6, y0: 12, flat: true });
  }

  /** Papierschnipsel (Einlochen). */
  burst(x, y, colors, t) {
    if (!this.calm) this.scene?.actors.bits.add(x, y, t, { n: this.perf.particles(60), colors, spread: 170, up: 330, size: 8, life: 1.3, flat: true });
  }

  /** Feldpunkt → Bühnen-px. */
  place(x, y) {
    return this.scene.project(x, y);
  }

  // ---------- Bild ----------
  /**
   * @param {{balls:{id:string,ball:object,active:boolean,waiting:boolean}[], time:number, aim:object|null, playing:boolean, calm:boolean}} state
   * @param {number} t Bilduhr in s @param {number} W @param {number} H Bühne in px
   */
  draw(state, t, W, H) {
    this.matchQuality(!!state.aim || state.balls.some((o) => o.ball.moving) || this.sinkingAt(t));
    const dt = Math.max(0, Math.min(0.1, t - (this.clock ?? t)));
    this.clock = t;
    this.calm = state.calm;
    const s = this.scene;
    s.fit(W, H, MARGIN);
    const w = renderWidth(this.quality, this.perf, W);
    const h = Math.round((w * H) / W);
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false);

    for (const o of state.balls) this.track(o, state, t);
    const target = focusOf(state.balls) ?? (this.sinkingAt(t) && !state.aim ? this.course.hole : null);
    s.update({ ...state, trails: this.trails, sinking: this.sinking, target }, t, dt);
    this.renderer.render(s.root, s.camera);
    this.drawLabels(state, dt, W, H);
  }

  /** Läuft das Einlochen (samt Blick aufs Loch) gerade noch? */
  sinkingAt(t) {
    return Object.values(this.sinking).some((o) => t - o.t0 < FOLLOW_AFTER_S);
  }

  track({ id, ball: b, active }, state, t) {
    const line = this.trails[id] ?? (this.trails[id] = []);
    if (!b.moving) {
      if (line.length) line.splice(0, 2);
      return;
    }
    const last = line[line.length - 1];
    if (last && Math.hypot(last[0] - b.x, last[1] - b.y) > 60) line.length = 0; // Sprung (Kamin) → Spur neu beginnen
    line.push([b.x, b.y]);
    if (line.length > 16) line.shift();
    if (zoneAt(this.course, b.x, b.y)?.type !== 'snow') return;
    const { actors, rnd, season } = this.scene;
    if (active) actors.dent(b.x, b.y); // eine Rille genügt: die des geschlagenen Balls
    if (!state.calm && Math.hypot(b.vx, b.vy) > 60 && rnd() < 0.5) {
      actors.bits.add(b.x, b.y, t, { n: 2, colors: [season ? '#ffffff' : '#f0d79a'], spread: 50, up: 110, size: 4, life: 0.5, drift: [b.vx * 0.2, b.vy * 0.2] });
    }
  }

  // ---------- Papierschilder ----------
  /** Avatar nachgeladen oder Schrift da → Schilder neu malen. */
  setImage(id, img) {
    this.images[id] = img;
    this.labelScale = null;
  }

  redrawLabels() {
    this.labelScale = null;
  }

  makeLabels(k) {
    if (this.labelScale === k) return;
    this.labelScale = k;
    for (const p of this.players) {
      this.labels[p.id]?.root.remove();
      const letter = (p.name?.[0] ?? '?').toUpperCase();
      const img = this.images[p.id] ?? null;
      const part = (canvas, cls) => {
        canvas.className = cls;
        canvas.style.width = `${canvas.width / k}px`;
        canvas.style.height = `${canvas.height / k}px`;
        return { el: canvas, w: canvas.width / k, h: canvas.height / k };
      };
      const root = document.createElement('div');
      root.className = 'golf-tag';
      root.hidden = true;
      const stick = document.createElement('i');
      const l = { root, stick, big: part(makeTag(img, p.color, letter, k, 22), 'big'), small: part(makeTag(img, p.color, letter, k, 17), 'small'), name: part(makeNameTag(p.name, p.color, k), 'name') };
      root.append(stick, l.big.el, l.small.el, l.name.el);
      this.overlay.append(root);
      this.labels[p.id] = l;
    }
  }

  drawLabels(state, dt, W, H) {
    this.makeLabels(this.perf.resolution({ scaled: false }));
    const s = this.scene;
    const bounds = { x0: 8, y0: 8, x1: W - 8, y1: H - 84 };
    const [hx, hy] = this.course.hole;
    const cup = s.project(hx, hy);
    const flag = s.project(hx + 82, hy, 110);
    const around = (p, rx, ry, weight) => ({ x0: p[0] - rx, x1: p[0] + rx, y0: p[1] - ry, y1: p[1] + ry, weight });
    const px = Math.abs(s.project(hx + 100, hy)[0] - cup[0]) / 100; // px je Feldeinheit
    const fixed = [around(cup, 34, 26, 6), { x0: cup[0], x1: flag[0], y0: flag[1], y1: flag[1] + 60 * px, weight: 1 }];
    const spots = state.balls.filter((o) => s.actors.balls[o.id].visible).map((o) => {
      const at = s.actors.balls[o.id].at;
      return { o, p: s.project(at[0], at[1], BALL_VIEW_R + Math.max(0, o.ball.z)) };
    });
    const r = BALL_VIEW_R * px + 3;
    const arrow = [];
    const cur = spots.find((q) => q.o.active);
    const aiming = !!(state.aim && cur && state.playing && !cur.o.ball.moving);
    if (aiming) {
      const { x, y } = cur.o.ball;
      for (let d = 60; d < aimLength(state.aim.power) + 30; d += 30) arrow.push(around(s.project(x + Math.cos(state.aim.angle) * d, y + Math.sin(state.aim.angle) * d), 10, 10, 3));
    }
    let own = null;
    for (const [id, l] of Object.entries(this.labels)) {
      const q = spots.find((c) => c.o.id === id);
      const onScreen = q && q.p[0] > 0 && q.p[0] < W && q.p[1] > 0 && q.p[1] < H; // Kamera kann kurz woanders sein
      const show = onScreen && !q.o.waiting && !q.o.ball.sunk;
      if (l.root.hidden === !!show) l.root.hidden = !show;
      if (!show) {
        delete this.spots[id];
        l.at = null;
        continue;
      }
      const active = q.o.active;
      const tag = active ? l.big : l.small;
      const avoid = [...fixed, ...spots.filter((c) => c !== q).map((c) => around(c.p, r, r, 4)), ...(active ? arrow : [])];
      const lay = placeTag({ x: q.p[0], y: q.p[1], tw: tag.w, nw: active ? l.name.w : 0, nh: l.name.h, bounds, prev: this.spots[id] ?? null, avoid });
      this.spots[id] = lay.spot;
      if (active) own = lay;
      this.moveLabel(l, q.p, lay, active, dt);
    }
    this.drawPlate(aiming ? cur : null, state.aim, own, [...fixed.slice(0, 1), ...spots.filter((c) => c !== cur).map((c) => around(c.p, r, r, 1))], W, H);
  }

  /** Schild an seinen Platz schieben; Platzwechsel gleiten, die Bewegung mit dem Ball folgt sofort. */
  moveLabel(l, p, lay, active, dt) {
    const goal = [lay.tag.x0 - p[0], lay.tag.y0 - p[1], lay.name ? lay.name.x0 - p[0] : 0, lay.name ? lay.name.y0 - p[1] : 0];
    if (!l.at || l.active !== active) l.at = goal;
    else {
      const k = this.calm ? 1 : 1 - Math.exp(-dt * 12);
      l.at = l.at.map((v, i) => (Math.abs(goal[i] - v) < 0.4 ? goal[i] : v + (goal[i] - v) * k));
    }
    l.active = active;
    const [tx, ty, nx, ny] = l.at;
    const size = active ? l.big.w : l.small.w;
    const set = (el, key, value) => {
      if (el[key] === value) return;
      el[key] = value;
      el.style.transform = value;
    };
    const cx = tx + size / 2;
    const cy = ty + size / 2;
    const move = (x, y) => `translate(${(p[0] + x).toFixed(1)}px,${(p[1] + y).toFixed(1)}px)`;
    set(active ? l.big.el : l.small.el, 'lay', move(tx, ty));
    if (active) set(l.name.el, 'lay', move(nx, ny));
    set(l.stick, 'lay', `${move(0, 0)} rotate(${(Math.atan2(cy, cx) * 57.2958).toFixed(1)}deg) scaleX(${(Math.hypot(cx, cy) / 100).toFixed(3)})`);
    const cls = active ? 'golf-tag active' : 'golf-tag';
    if (l.root.className !== cls) l.root.className = cls;
  }

  /** Stärketafel im freien Quadranten neben dem Ball (dieselbe Regel wie in 2D). */
  drawPlate(cur, aim, own, avoid, W, H) {
    if (!cur) {
      if (this.plate && !this.plate.hidden) this.plate.hidden = true;
      this.plateSpot = null;
      return;
    }
    const k = this.labelScale;
    if (!this.plate) {
      const c = (this.plate = document.createElement('canvas'));
      c.className = 'golf-plate';
      c.style.width = `${PLATE_W + 8}px`;
      c.style.height = `${PLATE_H + 8}px`;
      this.overlay.append(c);
    }
    this.plate.hidden = false;
    const percent = Math.round(aim.power * 100);
    if (this.plate.shown !== `${percent}|${k}`) {
      this.plate.shown = `${percent}|${k}`;
      this.plate.width = Math.ceil((PLATE_W + 8) * k);
      this.plate.height = Math.ceil((PLATE_H + 8) * k);
      const g = this.plate.getContext('2d');
      g.setTransform(k, 0, 0, k, 0, 0);
      drawPlate(g, PLATE_W / 2 + 1, PLATE_H / 2 + 1, aim.power);
    }
    const b = cur.o.ball;
    const [bx, by] = this.scene.project(b.x, b.y, BALL_VIEW_R);
    const far = Math.min(Math.max(aimLength(aim.power) + AIM_DOTS, firstWallDistance(this.course, b.x, b.y, aim.angle) + 24), 1200);
    const [ex, ey] = this.scene.project(b.x + Math.cos(aim.angle) * far, b.y + Math.sin(aim.angle) * far);
    const rect = (q) => ({ cx: (q.x0 + q.x1) / 2, cy: (q.y0 + q.y1) / 2, w: q.x1 - q.x0, h: q.y1 - q.y0 });
    const p = placePowerPlate({
      bx, by, angle: Math.atan2(ey - by, ex - bx), reach: Math.hypot(ex - bx, ey - by),
      bounds: { x0: 12, y0: 12, x1: W - 12, y1: H - 90 }, avoid: [...(own ? [own.tag, own.name] : []), ...avoid].filter(Boolean).map(rect), prev: this.plateSpot,
    });
    this.plateSpot = p.q;
    this.plate.style.transform = `translate(${(p.cx - PLATE_W / 2).toFixed(1)}px,${(p.cy - PLATE_H / 2).toFixed(1)}px)`;
  }
}
