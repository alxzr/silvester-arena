// Haubenalarm – Spiellogik ohne DOM (testbar): Sittiche hüpfen über Stangen, fangen Futter,
// weichen Böllern aus und dürfen sich gegenseitig auf den Kopf springen. Danach: Pfeif-Finale.

export const W = 1920;
export const H = 900;
export const GROUND = 790;
/** Einseitige Stangen: von unten durchspringen, von oben landen. */
export const PERCHES = [
  { x1: 210, x2: 720, y: 572 },
  { x1: 1200, x2: 1710, y: 572 },
  { x1: 690, x2: 1230, y: 352 },
];

const GRAVITY = 2700;
const JUMP_V = 1280;
const FLAP_V = 860; // ein Flattersprung in der Luft
const GLIDE_MAX = 250; // gedrückt halten = langsam segeln
const RUN = 560;
const ACCEL = 3400;
const FRICTION_GROUND = 3000;
const FRICTION_AIR = 900;
/** Vogelgröße (Grafik und Trefferzonen). */
export const BIRD_SCALE = 1.2;
const BODY_Y = 50 * BIRD_SCALE; // Körpermitte über den Füßen
const BIRD_HALF = 34 * BIRD_SCALE;
const PICK_R = 62 * BIRD_SCALE;
const STOMP_STUN = 1.1;
const BOOM_STUN = 1.5;
const BOOM_R = 175;
const ITEM_LIFE = 4.2;
const FUSE = 1.0;

export const ITEMS = {
  seed: { points: 1, r: 16 },
  millet: { points: 3, r: 26 },
  gold: { points: 5, r: 26 },
  bomb: { points: 0, r: 22 },
};

export const DURATIONS = [60, 90, 120];

/** Was als Nächstes vom Himmel fällt – später im Spiel mehr Gold und mehr Böller. */
export function pickKind(progress, rng = Math.random) {
  const w = { seed: 58, millet: 22, gold: 3 + 5 * progress, bomb: 11 + 9 * progress };
  let r = rng() * (w.seed + w.millet + w.gold + w.bomb);
  for (const k of ['seed', 'millet', 'gold', 'bomb']) {
    r -= w[k];
    if (r < 0) return k;
  }
  return 'seed';
}

/** Futter pro Sekunde – steigt im Lauf des Spiels, im Endspurt doppelt. */
export function spawnRate(progress, players, finalRush) {
  const base = (1.15 + 1.5 * progress) * (0.7 + 0.15 * Math.max(1, players));
  return finalRush ? base * 2 : base;
}

/** Die Stange direkt unter (x, y) – inkl. Boden. */
export function surfaceBelow(x, y) {
  let best = GROUND;
  for (const p of PERCHES) if (x >= p.x1 && x <= p.x2 && p.y >= y - 0.5 && p.y < best) best = p.y;
  return best;
}

export class TielGame {
  /**
   * @param {{players:{id:string,name:string,color:string}[], duration?:number, rng?:() => number}} o
   */
  constructor({ players, duration = 90, rng = Math.random }) {
    this.rng = rng;
    this.duration = DURATIONS.includes(duration) ? duration : 90;
    this.t = 0;
    this.items = [];
    this.itemSeq = 0;
    this.spawnAcc = 0.6;
    this.birds = players.map((p, i) => {
      const n = players.length;
      const x = Math.round(W * (i + 1) / (n + 1));
      return {
        id: p.id, x, y: GROUND, vx: 0, vy: 0, ground: true, facing: i < n / 2 ? 1 : -1,
        input: { l: false, r: false, j: false }, jumpHeld: false, flapped: false,
        stun: 0, happy: 0, eat: 0, walk: 0, flap: 0,
        score: 0, stats: { eaten: 0, gold: 0, stomps: 0, stomped: 0, booms: 0 },
        away: false,
      };
    });
    this.byId = Object.fromEntries(this.birds.map((b) => [b.id, b]));
  }

  get progress() {
    return Math.min(1, this.t / this.duration);
  }

  get left() {
    return Math.max(0, this.duration - this.t);
  }

  get over() {
    return this.t >= this.duration;
  }

  get finalRush() {
    return this.left <= 10 && !this.over;
  }

  setInput(id, inp) {
    const b = this.byId[id];
    if (!b) return;
    b.input = { l: !!inp.l, r: !!inp.r, j: !!inp.j };
  }

  /** Handy weg: Vogel bleibt sitzen (kein Dauerlauf mit „klemmender“ Taste). */
  setAway(id, away) {
    const b = this.byId[id];
    if (!b) return;
    b.away = away;
    if (away) b.input = { l: false, r: false, j: false };
  }

  releaseAll() {
    for (const b of this.birds) b.input = { l: false, r: false, j: false };
  }

  /** Simulation; gibt Ereignisse für Ton & Effekte zurück. */
  update(dt) {
    const events = [];
    if (this.over || dt <= 0) return events;
    let rest = Math.min(dt, 0.1);
    while (rest > 1e-6) {
      const h = Math.min(rest, 1 / 120);
      this.step(h, events);
      rest -= h;
    }
    return events;
  }

  step(dt, events) {
    this.t += dt;
    if (this.over) return;
    // Nachschub vom Himmel
    this.spawnAcc += spawnRate(this.progress, this.birds.length, this.finalRush) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawn();
    }
    for (const b of this.birds) this.moveBird(b, dt, events);
    this.birdContacts(events);
    this.moveItems(dt, events);
  }

  spawn(kind = pickKind(this.progress, this.rng), x = 110 + this.rng() * (W - 220)) {
    const it = {
      id: ++this.itemSeq, kind, x, y: -40, vx: 0, vy: 120 + this.rng() * 80,
      sway: this.rng() * Math.PI * 2, spin: (this.rng() - 0.5) * 3, rot: this.rng() * 6,
      landed: false, life: ITEM_LIFE, fuse: kind === 'bomb' ? null : undefined, fromSky: true,
    };
    this.items.push(it);
    return it;
  }

  moveBird(b, dt, events) {
    b.happy = Math.max(0, b.happy - dt);
    b.eat = Math.max(0, b.eat - dt);
    if (b.stun > 0) {
      b.stun = Math.max(0, b.stun - dt);
      b.jumpHeld = b.input.j; // nach dem Aufwachen nicht sofort springen
    }
    const stunned = b.stun > 0;
    const inp = stunned ? { l: false, r: false, j: false } : b.input;
    const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    if (dir) {
      b.facing = dir;
      b.vx += dir * ACCEL * dt;
      b.vx = Math.max(-RUN, Math.min(RUN, b.vx));
    } else {
      const f = (b.ground ? FRICTION_GROUND : FRICTION_AIR) * dt;
      b.vx = Math.abs(b.vx) <= f ? 0 : b.vx - Math.sign(b.vx) * f;
    }
    // Springen (Flanke), in der Luft einmal flattern, gedrückt halten = segeln
    if (inp.j && !b.jumpHeld) {
      if (b.ground) {
        b.vy = -JUMP_V;
        b.ground = false;
        b.flapped = false;
        events.push({ type: 'jump', id: b.id });
      } else if (!b.flapped) {
        b.vy = Math.min(b.vy, -FLAP_V);
        b.flapped = true;
        b.flap = 0.35;
        events.push({ type: 'flap', id: b.id });
      }
    }
    b.jumpHeld = inp.j;
    const glide = inp.j && b.vy > 0;
    b.vy += GRAVITY * (glide ? 0.3 : 1) * dt;
    if (glide) b.vy = Math.min(b.vy, GLIDE_MAX);
    b.flap = Math.max(0, b.flap - dt);

    const prevY = b.y;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < 60) { b.x = 60; b.vx = Math.max(0, b.vx); }
    if (b.x > W - 60) { b.x = W - 60; b.vx = Math.min(0, b.vx); }
    if (b.y < 40) { b.y = 40; b.vy = Math.max(0, b.vy); }

    // Landen auf Stange oder Boden (nur von oben)
    b.ground = false;
    if (b.vy >= 0) {
      const s = surfaceBelow(b.x, prevY);
      if (b.y >= s && prevY <= s + 0.5) {
        b.y = s;
        b.vy = 0;
        b.ground = true;
        b.flapped = false;
      }
    }
    if (b.ground && Math.abs(b.vx) > 20) b.walk += dt * Math.abs(b.vx) / 60;
  }

  birdContacts(events) {
    const bs = this.birds;
    for (let i = 0; i < bs.length; i++) {
      for (let k = 0; k < bs.length; k++) {
        if (i === k) continue;
        const a = bs[i];
        const v = bs[k];
        // Kopfsprung: a fällt auf v's Kopf
        if (a.vy > 120 && v.stun <= 0 && Math.abs(a.x - v.x) < 52 * BIRD_SCALE && a.y > v.y - 112 * BIRD_SCALE && a.y < v.y - 62 * BIRD_SCALE) {
          a.vy = -980;
          a.flapped = false;
          a.happy = 0.8;
          v.stun = STOMP_STUN;
          a.stats.stomps++;
          v.stats.stomped++;
          const lost = this.loseSeeds(v, 1);
          events.push({ type: 'stomp', id: a.id, victim: v.id, lost, x: v.x, y: v.y - 90 * BIRD_SCALE });
        }
      }
    }
    // Rempeln nebeneinander: auseinanderschieben
    for (let i = 0; i < bs.length; i++) {
      for (let k = i + 1; k < bs.length; k++) {
        const a = bs[i];
        const v = bs[k];
        const dx = v.x - a.x;
        if (Math.abs(dx) < BIRD_HALF * 2 && Math.abs(a.y - v.y) < 60 * BIRD_SCALE) {
          const push = (BIRD_HALF * 2 - Math.abs(dx)) / 2;
          const s = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
          a.x -= s * push;
          v.x += s * push;
          const rel = a.vx - v.vx;
          if (rel * s > 0) {
            const avg = (a.vx + v.vx) / 2;
            a.vx = avg - s * 120;
            v.vx = avg + s * 120;
            if (Math.abs(rel) > 500) events.push({ type: 'bump', id: a.id, other: v.id });
          }
        }
      }
    }
  }

  /** Vogel verliert Körner – sie fliegen als einzelne Körner davon (andere können sie schnappen). */
  loseSeeds(b, n) {
    const lost = Math.min(n, b.score);
    b.score -= lost;
    for (let i = 0; i < lost; i++) {
      this.items.push({
        id: ++this.itemSeq, kind: 'seed', x: b.x, y: b.y - 80 * BIRD_SCALE, vx: (this.rng() - 0.5) * 700, vy: -520 - this.rng() * 260,
        sway: 0, spin: (this.rng() - 0.5) * 12, rot: 0, landed: false, life: ITEM_LIFE, fromSky: false, grace: 0.45, lostBy: b.id,
      });
    }
    return lost;
  }

  moveItems(dt, events) {
    const keep = [];
    for (const it of this.items) {
      if (it.grace) it.grace = Math.max(0, it.grace - dt);
      if (!it.landed) {
        if (it.fromSky) {
          it.vy = Math.min(it.vy + 260 * dt, 360);
          it.sway += dt * 2.2;
          it.vx = Math.sin(it.sway) * 60;
        } else {
          it.vy = Math.min(it.vy + 1500 * dt, 900);
          it.vx *= 1 - 0.8 * dt;
        }
        it.rot += it.spin * dt;
        const prevY = it.y;
        it.x = Math.max(30, Math.min(W - 30, it.x + it.vx * dt));
        it.y += it.vy * dt;
        if (it.vy > 0) {
          const s = surfaceBelow(it.x, prevY);
          if (it.y >= s && prevY <= s + 0.5) {
            it.y = s;
            it.landed = true;
            it.vx = 0;
            it.vy = 0;
            if (it.kind === 'bomb') it.fuse = FUSE;
          }
        }
      } else {
        it.life -= dt;
        if (it.kind === 'bomb') it.fuse -= dt;
      }
      // Böller: am Boden nach der Lunte, in der Luft sofort bei Kontakt
      if (it.kind === 'bomb') {
        const hit = !it.landed && this.birds.some((b) => b.stun <= 0 && near(b, it));
        if (hit || (it.landed && it.fuse <= 0)) {
          this.explode(it, events);
          continue;
        }
        keep.push(it);
        continue;
      }
      if (it.life <= 0) continue;
      const eater = !it.grace && this.birds.find((b) => b.stun <= 0 && near(b, it));
      if (eater) {
        const pts = ITEMS[it.kind].points;
        eater.score += pts;
        eater.stats.eaten += 1;
        if (it.kind === 'gold') eater.stats.gold++;
        eater.happy = it.kind === 'seed' ? 0.45 : 1.1;
        eater.eat = 0.25;
        events.push({ type: 'eat', id: eater.id, kind: it.kind, points: pts, x: it.x, y: it.y, stolen: it.lostBy && it.lostBy !== eater.id ? it.lostBy : null });
        continue;
      }
      keep.push(it);
    }
    this.items = keep;
  }

  explode(it, events) {
    const hit = [];
    for (const b of this.birds) {
      const d = Math.hypot(b.x - it.x, b.y - BODY_Y - it.y);
      if (d > BOOM_R) continue;
      const s = Math.sign(b.x - it.x) || (this.rng() < 0.5 ? -1 : 1);
      b.stun = BOOM_STUN;
      b.vx = s * 620;
      b.vy = -760;
      b.ground = false;
      b.stats.booms++;
      const lost = this.loseSeeds(b, 2);
      hit.push({ id: b.id, lost });
    }
    events.push({ type: 'boom', x: it.x, y: it.y, hit });
  }

  /** Platzierung nach Punkten (Gleichstand = gleicher Platz). */
  ranking(extra = {}) {
    const rows = this.birds.map((b) => ({ id: b.id, score: b.score + (extra[b.id] ?? 0) }));
    rows.sort((a, b) => b.score - a.score);
    let place = 0;
    let last = null;
    rows.forEach((r, i) => {
      if (r.score !== last) place = i + 1;
      last = r.score;
      r.place = place;
    });
    return rows;
  }
}

function near(b, it) {
  return Math.hypot(b.x - it.x, b.y - BODY_Y - it.y) < PICK_R + ITEMS[it.kind].r * 0.4;
}

// ---- Pfeif-Finale -------------------------------------------------------------------------------

export const NOTES = 4;
export const MELODY_LENGTHS = [3, 4, 5, 6, 7];
export const WHISTLE_POINTS = 3;

/** Zufällige Melodie: nie dreimal derselbe Ton hintereinander. */
export function makeMelody(len, rng = Math.random) {
  const out = [];
  while (out.length < len) {
    const n = Math.floor(rng() * NOTES);
    if (out.length >= 2 && out[out.length - 1] === n && out[out.length - 2] === n) continue;
    out.push(n);
  }
  return out;
}

/** Jede Runde baut auf der vorigen auf (wie beim Merkspiel): ein Ton mehr. */
export function growMelody(prev, len, rng = Math.random) {
  const m = prev.slice(0, len);
  while (m.length < len) m.push(...makeMelody(1, rng).filter((n) => !(m.length >= 2 && m[m.length - 1] === n && m[m.length - 2] === n)));
  return m;
}

/** Wie viele Töne stimmen von vorne? */
export function matchMelody(melody, notes) {
  if (!Array.isArray(notes)) return 0;
  let i = 0;
  while (i < melody.length && i < notes.length && Number(notes[i]) === melody[i]) i++;
  return i;
}

/** Spieldauer der Vorführung in ms. */
export function melodyMs(len, step = 520) {
  return len * step + 300;
}
