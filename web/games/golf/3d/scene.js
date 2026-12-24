// Eine Bahn als three.js-Szene: baut Kulisse, Bahn, Hindernisse und Bälle auf und bewegt die Kamera.
// Kennt weder DOM noch Spielablauf (das macht view.js) und braucht zum Bauen keinen Renderer – so prüfen es die Tests.
import * as T from '../../../vendor/three.module.min.js';
import { courseAreas, seeded } from '../render.js';
import { Actors } from './actors.js';
import { RAIL_H, RAIL_W, buildField, heightOf, rampOf } from './field.js';
import { X, Z } from './geometry.js';
import { buildObstacles, buildWind } from './obstacles.js';
import { boundsOf, cutoutsOf, offset } from './shapes.js';
import { buildWorld, worldLook } from './worlds.js';

const ELEVATION = (46 * Math.PI) / 180; // Blick schräg von oben, nie gedreht: rechts am Handy ist rechts am TV
const FLAG = { top: 116, side: 86 };
const FOLLOW = { x: 0.42, z: 0.36, zoom: 0.17, tilt: 0.07 }; // wie weit die Kamera dem rollenden Ball nachgeht

/** Sonne samt Schattenkarte – eine für alle Bahnen, damit die Karte nicht jedes Mal neu entsteht. */
export class Sun {
  constructor(shadowSize) {
    const d = (this.light = new T.DirectionalLight('#ffffff', 2));
    d.castShadow = true;
    const k = 950;
    Object.assign(d.shadow.camera, { left: -k, right: k, top: k * 0.8, bottom: -k * 0.8, near: 100, far: 2600 });
    d.shadow.mapSize.set(shadowSize, shadowSize);
    d.shadow.bias = -0.0006;
    d.shadow.normalBias = 1.6;
    d.shadow.radius = 5;
  }

  aim(x, z, color, power) {
    this.light.target.position.set(x, 0, z);
    this.light.position.set(x - 800, 800, z + 230);
    this.light.color.set(color);
    this.light.intensity = power;
  }

  dispose() {
    this.light.shadow.dispose();
    this.light.dispose();
  }
}

export class GolfScene {
  /**
   * @param {object} course Bahn aus courses.js
   * @param {{no:number, season:boolean, players:{id:string,color:string}[], pool:import('./pool.js').Pool, sun:Sun,
   *   quality:{live:boolean, lights:number, flakes:number}, staged?:boolean}} o  staged: nicht auf einen Schlag bauen –
   *   wer die Szene anlegt, geht selbst durch build() und ruft am Ende takeSun()
   */
  constructor(course, { no, season, players, pool, sun, quality, staged = false }) {
    Object.assign(this, { course, no, season, pool, sun, quality });
    this.root = new T.Scene();
    this.rnd = seeded(no * 53 + (course.world ?? 0) * 11 + 5);
    this.world = worldLook(course, season);
    this.areas = courseAreas(course);
    this.box = boundsOf(this.areas.flat());
    this.cutouts = cutoutsOf(course);
    this.ramp = rampOf(course);
    this.height = heightOf(this.ramp);
    this.animations = [];
    this.instanced = [];
    this.scratch = { m: new T.Matrix4(), q: new T.Quaternion(), p: new T.Vector3(), s: new T.Vector3(), up: new T.Vector3(0, 1, 0) };
    this.camera = new T.PerspectiveCamera(30, 2, 100, 6000);
    this.follow = -0.2; // die Bahn stellt sich mit einer kurzen Anfahrt vor
    this.look = null;
    this.time = null;
    if (staged) return;
    for (const _ of this.build(players));
    this.takeSun();
  }

  /** Alles bauen; jeder Schritt passt am Fernseher in wenige Bilder. */
  *build(players) {
    yield* buildWorld(this);
    yield;
    buildField(this);
    yield;
    this.kick = buildObstacles(this).kick;
    this.actors = new Actors(this, players);
  }

  /** Die gemeinsame Sonne hierher holen und auf diese Bahn richten (sie scheint immer nur in einer Szene). */
  takeSun() {
    const { sun, box, root } = this;
    if (sun.light.parent === root) return;
    sun.aim(X((box.x0 + box.x1) / 2), Z((box.y0 + box.y1) / 2), ...this.world.sun);
    root.add(sun.light, sun.light.target);
  }

  // ---------- Bauhilfen für field/obstacles/worlds ----------
  /** fn(clock, time, t) je Bild – clock: Zierbewegungen (steht im Sparmodus), time: Spielzeit der Physik, t: Bilduhr. */
  anim(fn) {
    this.animations.push(fn);
  }

  wind(zone) {
    buildWind(this, zone);
  }

  /**
   * Netz in die Szene stellen. moves: bewegt sich (wirft nur bei laufenden Schatten einen Schatten),
   * shared: Geometrie gehört schon dem Vorrat.
   */
  mesh(geometry, material, { cast = true, recv = true, order = 0, moves = false, shared = false } = {}) {
    if (!shared) this.pool.add(geometry);
    const o = new T.Mesh(geometry, material);
    o.castShadow = cast && (this.quality.live || !moves);
    o.receiveShadow = recv;
    o.renderOrder = order;
    this.root.add(o);
    return o;
  }

  /** Dasselbe Netz n-mal in einem Zeichenaufruf. shared: Geometrie gehört schon dem Vorrat. */
  instances(geometry, material, n, { cast = true, recv = true, shared = false } = {}) {
    if (!shared) this.pool.add(geometry);
    const o = new T.InstancedMesh(geometry, material, n);
    o.castShadow = cast;
    o.receiveShadow = recv;
    o.frustumCulled = false;
    this.instanced.push(o);
    this.root.add(o);
    return o;
  }

  /** Lage mit Drehung um die Hochachse; der Rückgabewert wird beim nächsten Aufruf überschrieben. */
  matrix(x, y, z, turn = 0, sx = 1, sy = sx, sz = sx) {
    const { m, q, p, s, up } = this.scratch;
    return m.compose(p.set(x, y, z), q.setFromAxisAngle(up, turn), s.set(sx, sy, sz));
  }

  pose(x, y, z, euler, sx, sy, sz) {
    const { m, q, p, s } = this.scratch;
    return m.compose(p.set(x, y, z), q.setFromEuler(euler), s.set(sx, sy, sz));
  }

  // ---------- Kamera ----------
  /**
   * Abstand und Blickpunkt so wählen, dass die ganze Bahn samt Fahne ins Bild passt.
   * @param {number} w @param {number} h Bühne in px  @param {{top:number,bottom:number,side:number}} margin Rand in px
   */
  fit(w, h, margin) {
    const key = `${w}|${h}`;
    if (this.fitted === key) return;
    this.fitted = key;
    this.w = w;
    this.h = h;
    const cam = this.camera;
    cam.aspect = w / h;
    const pts = [];
    for (const a of this.areas) {
      for (const [x, y] of offset(a, RAIL_W + 4)) for (const up of [RAIL_H, -30]) pts.push(new T.Vector3(X(x), this.height(x, y) + up, Z(y)));
    }
    const [hx, hy] = this.course.hole;
    for (const dx of [0, FLAG.side]) pts.push(new T.Vector3(X(hx + dx), this.height(hx, hy) + FLAG.top, Z(hy)));
    // erlaubter Bereich in Bildkoordinaten −1 … 1
    const area = { x0: -1 + (2 * margin.side) / w, x1: 1 - (2 * margin.side) / w, y0: -1 + (2 * margin.bottom) / h, y1: 1 - (2 * margin.top) / h };
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    let c = { x: X((this.box.x0 + this.box.x1) / 2), y: this.ramp ? 26 : 0, z: Z((this.box.y0 + this.box.y1) / 2) };
    let d = 3000;
    const q = new T.Vector3();
    for (let i = 0; i < 16; i++) {
      this.place(c, d, ELEVATION);
      const b = boundsOf(pts.map((p) => { q.copy(p).project(cam); return [q.x, q.y]; }));
      const k = Math.max((b.x1 - b.x0) / (area.x1 - area.x0), (b.y1 - b.y0) / (area.y1 - area.y0));
      const half = d * tan;
      c = {
        x: c.x + ((b.x0 + b.x1) / 2 - (area.x0 + area.x1) / 2) * half * cam.aspect,
        y: c.y,
        z: c.z - (((b.y0 + b.y1) / 2 - (area.y0 + area.y1) / 2) * half) / Math.sin(ELEVATION),
      };
      d *= k;
    }
    this.home = { ...c, d };
  }

  place(c, d, elevation) {
    const cam = this.camera;
    cam.position.set(c.x, c.y + Math.sin(elevation) * d, c.z + Math.cos(elevation) * d);
    cam.lookAt(c.x, c.y, c.z);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /**
   * Dem rollenden Ball sanft nachgehen, sonst zügig zurück in die ruhige Gesamtansicht.
   * target: [x, y, eng] – eng 0…1: rollen mehrere Bälle weit auseinander, bleibt die Kamera näher an der Gesamtansicht
   */
  moveCamera(dt, target, calm) {
    const h = this.home;
    if (calm) {
      this.follow = 0;
      this.look = null;
    } else {
      const k = 1 - Math.exp(-dt * (target ? 2.2 : 4));
      const near = target?.[2] ?? 1;
      this.follow += ((target ? near : 0) - this.follow) * k;
      if (Math.abs(this.follow) < 0.002 && !target) this.follow = 0;
      if (!this.look) this.look = [h.x, h.z];
      const go = target ? [h.x + (X(target[0]) - h.x) * FOLLOW.x * near, h.z + (Z(target[1]) - h.z) * FOLLOW.z * near] : [h.x, h.z];
      for (const i of [0, 1]) {
        this.look[i] += (go[i] - this.look[i]) * k;
        if (!target && Math.abs(this.look[i] - go[i]) < 0.3) this.look[i] = go[i];
      }
    }
    const [x, z] = this.look ?? [h.x, h.z];
    this.place({ x, y: h.y, z }, h.d * (1 - FOLLOW.zoom * this.follow), ELEVATION - FOLLOW.tilt * Math.max(0, this.follow));
  }

  /** Feldpunkt (up: Höhe darüber) → Bühnen-px. */
  project(x, y, up = 0) {
    const v = this.scratch.p.set(X(x), this.height(x, y) + up, Z(y)).project(this.camera);
    return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h];
  }

  /**
   * Bild vorbereiten (alles bewegen), ohne zu rendern.
   * @param {{balls:{id:string, ball:object, active:boolean, waiting:boolean}[], time:number, aim:object|null, trails:Record<string, number[][]>,
   *   sinking:Record<string, {t0:number,from:number[]}>|null, playing:boolean, target:number[]|null, calm:boolean}} state
   * @param {number} t Bilduhr in s
   */
  update(state, t, dt) {
    const simDt = this.time === null ? 0 : Math.max(0, Math.min(0.1, state.time - this.time));
    this.time = state.time;
    const clock = state.calm ? 0 : t; // ruhig: Zierbewegungen stehen, Physik-Bewegungen laufen weiter
    if (this.snowfall) this.snowfall.visible = !state.calm;
    for (const fn of this.animations) fn(clock, state.time, t);
    this.actors.update(state, t, dt, simDt);
    this.moveCamera(dt, state.target, state.calm);
  }

  /** Instanz-Puffer freigeben; Geometrien, Texturen und Materialien räumt der Vorrat ab (Pool.sweep). */
  dispose() {
    for (const o of this.instanced) o.dispose();
    this.instanced.length = 0;
    this.root.remove(this.sun.light, this.sun.light.target);
    this.root.clear();
  }
}
