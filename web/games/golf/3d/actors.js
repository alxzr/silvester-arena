// Alles, was zum Spielzug gehört: Bälle, Spur, Zielpfeil, Ringe und Schnipsel.
// Die Lage kommt jedes Bild aus dem Spielzustand; hier wird nur gezeichnet.
import * as T from '../../../vendor/three.module.min.js';
import { BALL_R, HOLE_R } from '../physics.js';
import { AIM_DOTS, aimLength } from '../render.js';
import { Strip, X, Z } from './geometry.js';
import { coat, decal, matte } from './materials.js';
import { TAU } from './shapes.js';
import { ballTexture, blobTexture } from './textures.js';

/** Sichtbarer Ballradius (Physik: 11) – vom Sofa aus gut zu sehen; an Banden fällt der Unterschied nicht auf. */
export const BALL_VIEW_R = 14;
export const SINK_S = 0.55;
const RIPPLE_S = 0.9;
const IDLE = 0.85; // Deckkraft der Bälle, die schon im Feld liegen, aber nicht dran sind
const WAITING = 0.6; // … und derer, die am Abschlag noch warten
/** Plätze der wartenden Bälle auf der Abschlagmatte (alle beginnen am selben Punkt). */
const TEE_SLOTS = [[-32, -22], [32, -22], [-32, 22], [32, 22]];
const BITS = 140;

const rgba = (color, a = 1) => {
  const c = new T.Color(color);
  return [c.r, c.g, c.b, a];
};

class Ball {
  constructor(s, color, slot) {
    this.s = s;
    this.color = rgba(color);
    this.slot = TEE_SLOTS[slot % TEE_SLOTS.length];
    this.shift = null; // Versatz am Abschlag [dx, dy]
    this.spin = new T.Quaternion().setFromEuler(new T.Euler(0.5, 0.4, 0.9 + slot));
    const g = s.pool.get('Ball', () => new T.SphereGeometry(BALL_VIEW_R, 32, 22));
    // immer „durchsichtig“ angelegt: so wechselt der Ball zwischen blass und voll ohne neuen Shader
    this.material = s.pool.add(coat(s.pool, { map: ballTexture(s.pool, color), transparent: true, emissive: color, emissiveIntensity: 0.12, gloss: 0.6 }));
    this.mesh = new T.Mesh(g, this.material);
    this.mesh.receiveShadow = true;
    // hinter einem Hindernis scheint der Ball durch
    this.ghost = new T.Mesh(g, s.pool.add(new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthFunc: T.GreaterDepth, depthWrite: false })));
    s.root.add(this.mesh, this.ghost);
  }

  /** Ball um die gerollte Strecke drehen. */
  roll(dx, dy) {
    const d = Math.hypot(dx, dy);
    if (d < 1e-5) return;
    this.spin.premultiply(this.turn.setFromAxisAngle(this.axis.set(dy / d, 0, -dx / d), d / BALL_R));
  }

  /**
   * @param {{x:number,y:number,z:number,rx:number,ry:number,moving:boolean,sunk:boolean}} b
   * @param {{active:boolean, waiting:boolean, sink:number|null, from:number[]|null}} o sink: Anteil 0…1 des Einlochens
   */
  update(b, { active, waiting, sink, from }, dt, simDt) {
    const s = this.s;
    const [hx, hy] = s.course.hole;
    this.visible = !b.off && (!b.sunk || sink !== null);
    const bright = active || b.moving; // auch wer weggestoßen wird, ist voll zu sehen und wirft Schatten
    this.mesh.visible = this.visible;
    this.ghost.visible = false;
    if (!this.visible) return;
    const goal = waiting ? this.slot : [0, 0];
    if (!this.shift) this.shift = [...goal];
    const k = 1 - Math.exp(-dt * 9);
    this.shift[0] += (goal[0] - this.shift[0]) * k;
    this.shift[1] += (goal[1] - this.shift[1]) * k;
    let x = b.x + this.shift[0];
    let y = b.y + this.shift[1];
    let h = s.height(b.x, b.y) + BALL_VIEW_R + b.z;
    if (b.sunk) {
      const f = Math.min(1, sink * 1.8);
      const rattle = (1 - sink) * Math.sin(sink * 24) * 3;
      x = from[0] + (hx - from[0]) * f + rattle;
      y = from[1] + (hy - from[1]) * f - rattle * 0.6;
      h = s.height(hx, hy) + 2 - 34 * Math.min(1, sink * sink * 1.6) + Math.abs(Math.sin(sink * 9)) * 6 * (1 - sink);
    } else if (b.moving) this.roll(b.rx * simDt, b.ry * simDt);
    this.at = [x, y, h];
    this.mesh.position.set(X(x), h, Z(y));
    this.mesh.quaternion.copy(this.spin);
    this.mesh.castShadow = s.quality.live && bright;
    this.mesh.renderOrder = active ? 5 : bright ? 4 : 3;
    this.material.opacity = bright || b.sunk ? 1 : waiting ? WAITING : IDLE;
    this.material.depthWrite = bright;
    const cup = Math.hypot(b.x - hx, b.y - hy);
    if (bright && !b.sunk && cup > HOLE_R + BALL_VIEW_R) {
      this.ghost.visible = true;
      this.ghost.renderOrder = 7;
      this.ghost.position.copy(this.mesh.position);
    }
    /** Schatten unter dem Ball: Größe, 0 = keiner (über dem Loch) */
    this.shade = b.sunk || cup < HOLE_R ? 0 : BALL_VIEW_R * 2.9 + b.z;
  }
}
Ball.prototype.turn = new T.Quaternion();
Ball.prototype.axis = new T.Vector3();

/** Papierschnipsel, Schnee- und Wassertropfen: ein Instanz-Netz für alles. */
class Bits {
  constructor(s) {
    this.s = s;
    this.list = [];
    this.mesh = s.instances(new T.BoxGeometry(1, 1, 1), matte(s.pool, 'Schnipsel', () => ({ emissive: '#222222' })), BITS, { cast: false });
    this.mesh.setColorAt(0, new T.Color('#fff'));
    this.mesh.count = 0;
    this.color = new T.Color();
    this.euler = new T.Euler();
  }

  /**
   * @param {{n:number, colors:string[], spread:number, up:number, size:number, life:number, drift?:number[], y0?:number, flat?:boolean}} o
   */
  add(x, y, t, { n, colors, spread, up, size, life, drift = [0, 0], y0 = 8, flat = false }) {
    const r = this.s.rnd;
    for (let i = 0; i < n; i++) {
      const a = r() * TAU;
      const k = r();
      this.list.push({
        x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, y0, vx: Math.cos(a) * spread * k + drift[0], vy: Math.sin(a) * spread * k + drift[1],
        vz: up * (0.5 + r() * 0.8), t0: t, life: life * (0.6 + k * 0.6), color: colors[i % colors.length], size: size * (0.6 + k * 0.8), spin: 4 + k * 10, flat,
      });
    }
    if (this.list.length > BITS) this.list.splice(0, this.list.length - BITS);
  }

  update(t) {
    if (!this.list.length && !this.mesh.count) return;
    this.list = this.list.filter((p) => t - p.t0 < p.life && t >= p.t0);
    this.list.forEach((p, i) => {
      const a = t - p.t0;
      const up = Math.max(1, p.y0 + p.vz * a - 420 * a * a);
      const q = p.size * (1 - 0.5 * (a / p.life));
      this.mesh.setMatrixAt(i, this.s.pose(X(p.x + p.vx * a), this.s.height(p.x, p.y) + up, Z(p.y + p.vy * a), this.euler.set(a * p.spin, a * p.spin * 0.7, 0), q, p.flat ? 0.8 : q, p.flat ? q * 0.6 : q));
      this.mesh.setColorAt(i, this.color.set(p.color));
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Actors {
  /** @param {{id:string, color:string}[]} players */
  constructor(s, players) {
    this.s = s;
    this.colors = Object.fromEntries(players.map((p) => [p.id, p.color]));
    this.balls = Object.fromEntries(players.map((p, i) => [p.id, new Ball(s, p.color, i)]));
    this.bits = new Bits(s);

    this.shades = s.instances(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), decal(s.pool, 'Ballschatten', { map: blobTexture(s.pool), color: '#00120a', opacity: 0.75 }), players.length, { cast: false, recv: false });
    this.shades.renderOrder = 2;

    const ring = s.pool.get('Ring', () => new T.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2));
    const flat = () => s.pool.add(new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide }));
    this.pulse = s.mesh(ring, flat(), { cast: false, recv: false, order: 3, shared: true });
    this.wave = s.mesh(ring, flat(), { cast: false, recv: false, order: 3, shared: true });
    this.pulse.visible = this.wave.visible = false;

    const strip = (quads, key, order, options = {}) => {
      const q = new Strip(quads, decal(s.pool, key, { vertexColors: true, ...options }), order);
      s.pool.add(q.mesh.geometry);
      s.root.add(q.mesh);
      return q;
    };
    this.trail = strip(16 * players.length, 'Spur', 2);
    this.groove = strip(40, 'Rille', 1);
    this.arrow = strip(90, 'Pfeil', 8, { depthTest: false, toneMapped: false });
    this.grooves = [];
  }

  ripple(x, y, t, { color = '#eaf7ff', sunkIn = 0 } = {}) {
    this.waveAt = { x, y, t0: t, sunkIn };
    this.wave.material.color.set(color);
  }

  /** Rollt der Ball durch Schnee oder Sand, bleibt bis zum nächsten Schlag eine Rille zurück. */
  dent(x, y) {
    const last = this.grooves[this.grooves.length - 1];
    if (last && Math.hypot(last[0] - x, last[1] - y) < 8) return;
    if (last && Math.hypot(last[0] - x, last[1] - y) > 60) this.grooves.length = 0;
    this.grooves.push([x, y]);
    if (this.grooves.length > 40) this.grooves.shift();
    this.groove.reset();
    this.ribbon(this.groove, this.grooves, 5.6, () => 6.5, () => this.s.season ? [0.32, 0.42, 0.75, 0.6] : [0.42, 0.24, 0.06, 0.5]);
    this.groove.flush();
  }

  /** Band entlang von Punkten auf dem Boden an den Streifen anhängen; width, color: Funktionen des Anteils 0…1. */
  ribbon(strip, pts, lift, width, color) {
    let prev = null;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const f = pts.length > 1 ? i / (pts.length - 1) : 0;
      const w = width(f);
      const nx = (-(b[1] - a[1]) / l) * w;
      const ny = ((b[0] - a[0]) / l) * w;
      const h = this.s.height(p[0], p[1]) + lift;
      const cur = [[X(p[0] + nx), h, Z(p[1] + ny)], [X(p[0] - nx), h, Z(p[1] - ny)], color(f)];
      if (prev) strip.quad(prev[0], cur[0], cur[1], prev[1], prev[2], cur[2], cur[2], prev[2]);
      prev = cur;
    });
  }

  /** Zielpfeil: weiß mit Rand in Spielerfarbe und Tinte, dahinter die gepunktete Verlängerung. */
  setArrow(b, aim, color) {
    const key = aim ? `${aim.angle}|${aim.power}|${b.x}|${b.y}|${color}` : '';
    if (key === this.arrowKey) return;
    this.arrowKey = key;
    const strip = this.arrow;
    strip.reset();
    if (aim) {
      const len = aimLength(aim.power);
      const ca = Math.cos(aim.angle);
      const sa = Math.sin(aim.angle);
      const at = (d, o) => {
        const x = b.x + ca * d - sa * o;
        const y = b.y + sa * d + ca * o;
        return [X(x), this.s.height(x, y) + 5, Z(y)];
      };
      const steps = this.s.ramp ? 12 : 1;
      const from = Math.min(18, len - 24);
      const to = len - 16;
      for (const [edge, col] of [[4, '#171331'], [1.6, color], [-1.9, '#ffffff']]) {
        const c = rgba(col);
        for (let i = 0; i < steps; i++) {
          const [f0, f1] = [i / steps, (i + 1) / steps];
          const [d0, d1] = [from + (to - from) * f0, from + (to - from) * f1];
          const [w0, w1] = [4 + 4 * f0 + edge, 4 + 4 * f1 + edge];
          strip.quad(at(d0, -w0), at(d1, -w1), at(d1, w1), at(d0, w0), c);
        }
        const tip = at(len + 20 + edge * 1.8, 0);
        strip.quad(at(to - edge, -19 - edge * 1.5), tip, tip, at(to - edge, 19 + edge * 1.5), c);
      }
      const dots = Math.floor((AIM_DOTS - 40) / 24);
      for (let k = 0; k < dots; k++) {
        const d = len + 44 + k * 24;
        const c = [1, 1, 1, 0.9 - (k / dots) * 0.65];
        const p = Array.from({ length: 8 }, (_, i) => at(d + Math.cos((i / 8) * TAU) * 4.6, Math.sin((i / 8) * TAU) * 4.6));
        strip.quad(p[0], p[1], p[2], p[3], c);
        strip.quad(p[0], p[3], p[4], p[7], c);
        strip.quad(p[4], p[5], p[6], p[7], c);
      }
    }
    strip.flush();
  }

  /** @param {object} state siehe GolfScene.update */
  update(state, t, dt, simDt) {
    const s = this.s;
    let n = 0;
    for (const o of state.balls) {
      const view = this.balls[o.id];
      const fall = state.sinking?.[o.id];
      const sinking = fall && !state.calm ? (t - fall.t0) / SINK_S : Infinity;
      view.update(o.ball, { active: o.active, waiting: o.waiting, sink: sinking >= 0 && sinking <= 1 ? sinking : null, from: fall?.from }, dt, simDt);
      if (view.visible && view.shade) this.shades.setMatrixAt(n++, s.matrix(view.mesh.position.x + 2, s.height(o.ball.x, o.ball.y) + 1.9, view.mesh.position.z + 2, 0, view.shade, 1));
    }
    this.shades.count = n;
    this.shades.instanceMatrix.needsUpdate = true;

    const cur = state.balls.find((o) => o.active);
    const idle = !!cur && state.playing && !cur.ball.moving && !cur.ball.sunk;
    this.pulse.visible = idle;
    if (idle) {
      const p = (t * 0.85) % 1;
      this.pulse.position.set(X(cur.ball.x), s.height(cur.ball.x, cur.ball.y) + 3, Z(cur.ball.y));
      this.pulse.scale.setScalar(16 + p * 25);
      this.pulse.material.color.set(this.colors[cur.id]);
      this.pulse.material.opacity = 1 - p;
    }
    this.setArrow(cur?.ball, idle ? state.aim : null, cur ? this.colors[cur.id] : '#fff');

    const trails = Object.entries(state.trails ?? {}).filter(([, pts]) => pts.length);
    if (trails.length || this.trail.quads) {
      this.trail.reset();
      for (const [id, pts] of trails) {
        const c = this.balls[id].color;
        this.ribbon(this.trail, pts, 2.6, (f) => 1 + f * 9, (f) => [c[0], c[1], c[2], f * f * 0.65]);
      }
      this.trail.flush();
    }

    const w = this.waveAt;
    const age = w ? t - w.t0 : Infinity;
    this.wave.visible = age >= 0 && age < RIPPLE_S;
    if (this.wave.visible) {
      this.wave.position.set(X(w.x), s.height(w.x, w.y) + 3 - w.sunkIn, Z(w.y));
      this.wave.scale.setScalar(14 + age * 50);
      this.wave.material.opacity = 0.85 * (1 - age / RIPPLE_S);
    }
    this.bits.update(t);
  }
}
