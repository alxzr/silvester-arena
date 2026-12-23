// Korkenknall – Spiellogik ohne DOM (testbar, deterministisch mit eigenem Zufall):
// Jede:r hat unten eine Sektflasche und schießt Korken in ballistischen Bahnen auf Ziele,
// die durchs Bild schweben. Böller kosten Punkte und verursachen eine Ladehemmung.

export const W = 1920;
export const H = 900;
/** Oberkante der Bar-Theke, auf der die Flaschen stehen. */
export const BASE_Y = 872;
/** Abstand Flaschenboden → Mündung. */
export const BOTTLE_H = 236;
export const GRAVITY = 1500;
export const V_MIN = 760;
export const V_MAX = 1820;
export const CORK_R = 13;
export const RELOAD = 0.8;
export const JAM = 2.5;
export const COMBO_WINDOW = 2.2;
export const LUCKY_TIME = 6;
export const BOMB_PENALTY = 3;
export const BOMB_RADIUS = 170;
export const PYRAMID_BONUS = 5;
export const DURATIONS = [60, 90, 120];
/** Schussrichtung bleibt mindestens so weit über der Waagerechten. */
const MIN_ELEV = 0.17;
const MAX_TILT = 0.55;

export const TARGETS = {
  balloon: { points: 1, r: 40 },
  goldBalloon: { points: 2, r: 40 },
  star: { points: 3, r: 34 },
  glass: { points: 2, r: 27 },
  clover: { points: 2, r: 32 },
  pig: { points: 5, r: 42 },
  bomb: { points: 0, r: 30 },
};

/** Glückstreffer (für die Auszeichnung „Glückspilz“). */
export const LUCKY = new Set(['clover', 'pig']);

/** Was als Nächstes durchs Bild fliegt – im Schluss-Sprint mehr Sterne, Schweine und Goldballons. */
export function pickKind(progress, rush, rng = Math.random) {
  const w = rush
    ? { goldBalloon: 34, star: 30, bomb: 9, clover: 7, pig: 10 }
    : { balloon: 56 - 10 * progress, star: 13 + 7 * progress, bomb: 10 + 7 * progress, clover: 4, pig: 3 };
  const keys = Object.keys(w);
  let r = rng() * keys.reduce((s, k) => s + w[k], 0);
  for (const k of keys) {
    r -= w[k];
    if (r < 0) return k;
  }
  return keys[0];
}

/** Ziele pro Sekunde – steigt im Lauf des Spiels, im Schluss-Sprint fast doppelt. */
export function spawnRate(progress, players, rush) {
  const base = (1.25 + 0.8 * progress) * (0.8 + 0.12 * Math.max(1, players));
  return rush ? base * 1.9 : base;
}

/** x-Position der Flasche von Spieler i (von n). */
export function bottleX(i, n) {
  return Math.round(W * (i + 0.5) / Math.max(1, n));
}

/** Winkel auf „nach oben“ begrenzen (Bildschirmkoordinaten: y nach unten, −π/2 = senkrecht hoch). */
export function clampAngle(angle) {
  let a = Number(angle);
  if (!Number.isFinite(a)) a = -Math.PI / 2;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  if (a > -MIN_ELEV) a = a > Math.PI / 2 ? -Math.PI + MIN_ELEV : -MIN_ELEV;
  if (a < -Math.PI + MIN_ELEV) a = -Math.PI + MIN_ELEV;
  return a;
}

/** Neigung der Flasche passend zur Schussrichtung. */
export function tiltOf(angle) {
  return Math.max(-MAX_TILT, Math.min(MAX_TILT, (clampAngle(angle) + Math.PI / 2) * 0.6));
}

/** Mündung der Flasche (Startpunkt des Korkens). */
export function muzzle(bx, angle) {
  const t = tiltOf(angle);
  return { x: bx + Math.sin(t) * BOTTLE_H, y: BASE_Y - Math.cos(t) * BOTTLE_H };
}

export function speedOf(power) {
  const p = Math.max(0, Math.min(1, Number(power) || 0));
  return V_MIN + (V_MAX - V_MIN) * p;
}

/** Flugbahn ohne Ziele (für die Zielvorschau am TV): Punkte im Abstand step Sekunden. */
export function trajectory(bx, angle, power, secs = 0.45, step = 0.05) {
  const a = clampAngle(angle);
  const v = speedOf(power);
  const m = muzzle(bx, a);
  const pts = [];
  for (let t = step; t <= secs + 1e-9; t += step) {
    pts.push({ x: m.x + Math.cos(a) * v * t, y: m.y + Math.sin(a) * v * t + 0.5 * GRAVITY * t * t });
  }
  return pts;
}

export class KorkGame {
  /**
   * @param {{players:{id:string}[], duration?:number, rng?:() => number}} o
   */
  constructor({ players, duration = 60, rng = Math.random }) {
    this.rng = rng;
    this.duration = DURATIONS.includes(Number(duration)) ? Number(duration) : 60;
    this.t = 0;
    this.targets = [];
    this.corks = [];
    this.trays = [];
    this.seq = 0;
    this.spawnAcc = 0.7;
    this.nextTray = 7;
    const n = players.length;
    this.bottles = players.map((p, i) => ({
      id: p.id, i, x: bottleX(i, n),
      angle: -Math.PI / 2, aim: null, reload: 0, jam: 0, recoil: 0,
      combo: 0, comboT: 0, lucky: 0,
      score: 0, away: false,
      stats: { shots: 0, hitShots: 0, hits: 0, bombs: 0, lucky: 0, bestCombo: 0, stars: 0, glasses: 0, multi: 0 },
    }));
    this.byId = Object.fromEntries(this.bottles.map((b) => [b.id, b]));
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

  get rush() {
    return this.left <= 10 && !this.over;
  }

  /** Zielvorschau während des Ziehens (nur Anzeige). */
  setAim(id, angle, power) {
    const b = this.byId[id];
    if (!b) return;
    const p = Number(power);
    if (!Number.isFinite(p) || p <= 0.02) {
      b.aim = null;
      return;
    }
    b.aim = { angle: clampAngle(angle), power: Math.min(1, p) };
    b.angle = b.aim.angle;
  }

  setAway(id, away) {
    const b = this.byId[id];
    if (!b) return;
    b.away = away;
    if (away) b.aim = null;
  }

  /** Wie lange (s) noch bis zum nächsten Schuss? */
  cooldown(id) {
    const b = this.byId[id];
    return b ? Math.max(b.reload, b.jam) : 0;
  }

  /**
   * Schuss. Ergebnis: Korken oder null (nachladen, Ladehemmung, vorbei, zu wenig Kraft).
   * @returns {object|null}
   */
  shoot(id, angle, power) {
    const b = this.byId[id];
    const p = Number(power);
    if (!b || this.over || !Number.isFinite(p) || p < 0.04) return null;
    if (b.reload > 0 || b.jam > 0) return null;
    const a = clampAngle(angle);
    const v = speedOf(p);
    const m = muzzle(b.x, a);
    const c = { id: ++this.seq, owner: id, x: m.x, y: m.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: 0, spin: (this.rng() - 0.5) * 30, hits: 0, trail: [] };
    this.corks.push(c);
    b.angle = a;
    b.aim = null;
    b.reload = RELOAD;
    b.recoil = 1;
    b.stats.shots++;
    return c;
  }

  update(dt) {
    const events = [];
    if (this.over || dt <= 0) return events;
    let rest = Math.min(dt, 0.1);
    while (rest > 1e-6) {
      const h = Math.min(rest, 1 / 120);
      this.step(h, events);
      rest -= h;
      if (this.over) break;
    }
    return events;
  }

  step(dt, events) {
    this.t += dt;
    for (const b of this.bottles) {
      b.reload = Math.max(0, b.reload - dt);
      b.jam = Math.max(0, b.jam - dt);
      b.recoil = Math.max(0, b.recoil - dt * 3);
      b.lucky = Math.max(0, b.lucky - dt);
      if (b.combo && this.t - b.comboT > COMBO_WINDOW) b.combo = 0;
    }
    if (this.over) {
      this.corks = [];
      return;
    }
    this.spawnAcc += spawnRate(this.progress, this.bottles.length, this.rush) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.freeTargets() < 18) this.spawn();
    }
    this.nextTray -= dt;
    if (this.nextTray <= 0) {
      this.nextTray = 17;
      if (!this.trays.length && this.left > 6) this.spawnTray();
    }
    this.moveTrays(dt);
    this.moveTargets(dt);
    this.moveCorks(dt, events);
  }

  /** Ziele ohne die Gläser auf dem Tablett. */
  freeTargets() {
    let n = 0;
    for (const t of this.targets) if (!t.tray) n++;
    return n;
  }

  trayOf(target) {
    for (const tr of this.trays) if (tr.id === target.tray) return tr;
    return undefined;
  }

  // Die Schleifen unten laufen 120-mal je Sekunde: Sie räumen ihre Listen an Ort und Stelle auf, statt neue anzulegen.

  /** Neues Ziel am Rand (bzw. Ballon von unten). */
  spawn(kind = pickKind(this.progress, this.rush, this.rng)) {
    const r = this.rng;
    const dir = r() < 0.5 ? 1 : -1;
    const x0 = dir > 0 ? -70 : W + 70;
    const t = { id: ++this.seq, kind, x: x0, y: 0, vx: 0, vy: 0, base: 0, amp: 0, freq: 0, ph: r() * 6.28, rot: 0, spin: 0, age: 0, color: Math.floor(r() * 5) };
    if (kind === 'balloon' || kind === 'goldBalloon') {
      if (r() < 0.38) {
        // steigt zwischen den Flaschen auf
        t.x = 140 + r() * (W - 280);
        t.y = H + 60;
        t.vy = -(70 + r() * 60);
        t.amp = 26;
        t.freq = 1.3;
        t.rise = true;
      } else {
        t.vx = dir * (80 + r() * 110);
        t.base = 130 + r() * 430;
        t.amp = 14 + r() * 14;
        t.freq = 1.2 + r() * 0.6;
      }
    } else if (kind === 'star') {
      t.vx = dir * (250 + r() * 150);
      t.base = 90 + r() * 260;
      t.amp = 30 + r() * 30;
      t.freq = 2 + r();
      t.spin = dir * 2.5;
    } else if (kind === 'bomb') {
      t.vx = dir * (100 + r() * 120);
      t.base = 170 + r() * 360;
      t.amp = 10;
      t.freq = 1.5;
      t.spin = dir * 0.8;
    } else if (kind === 'clover') {
      t.vx = dir * (160 + r() * 90);
      t.base = 140 + r() * 320;
      t.amp = 40;
      t.freq = 1.6;
      t.spin = dir * 1.8;
    } else if (kind === 'pig') {
      t.vx = dir * (210 + r() * 100);
      t.base = 120 + r() * 300;
      t.amp = 80;
      t.freq = 2.4;
    }
    if (!t.rise) t.y = t.base + Math.sin(t.ph) * t.amp;
    this.targets.push(t);
    return t;
  }

  /** Tablett mit einer Sektgläser-Pyramide (3-2-1), das hin- und herfährt. */
  spawnTray() {
    const dir = this.rng() < 0.5 ? 1 : -1;
    const tray = { id: ++this.seq, x: dir > 0 ? -160 : W + 160, y: 400 + this.rng() * 120, vx: dir * 170, life: 15, glasses: 6, hitBy: null };
    this.trays.push(tray);
    const rows = [[-62, 0], [0, 0], [62, 0], [-31, 1], [31, 1], [0, 2]];
    for (const [dx, row] of rows) {
      this.targets.push({ id: ++this.seq, kind: 'glass', tray: tray.id, dx, dy: -36 - row * 70, x: tray.x + dx, y: tray.y - 36 - row * 70, vx: 0, vy: 0, rot: 0, spin: 0, age: 0 });
    }
    return tray;
  }

  moveTrays(dt) {
    if (!this.trays.length) return;
    let n = 0;
    for (const tr of this.trays) {
      tr.life -= dt;
      tr.x += tr.vx * dt;
      if (tr.life > 0) {
        if (tr.x < 190 && tr.vx < 0) tr.vx = -tr.vx;
        if (tr.x > W - 190 && tr.vx > 0) tr.vx = -tr.vx;
      }
      const gone = tr.glasses <= 0 || (tr.life <= 0 && (tr.x < -200 || tr.x > W + 200));
      if (gone) {
        this.targets = this.targets.filter((g) => g.tray !== tr.id);
        continue;
      }
      this.trays[n++] = tr;
    }
    this.trays.length = n;
  }

  moveTargets(dt) {
    let n = 0;
    for (const t of this.targets) {
      t.age += dt;
      t.rot += t.spin * dt;
      if (t.tray) {
        const tr = this.trayOf(t);
        if (!tr) continue;
        t.x = tr.x + t.dx;
        t.y = tr.y + t.dy;
        this.targets[n++] = t;
        continue;
      }
      t.x += t.vx * dt;
      if (t.rise) {
        t.y += t.vy * dt;
        t.x += Math.cos(t.age * t.freq + t.ph) * t.amp * t.freq * dt;
      } else {
        t.y = t.base + Math.sin(t.age * t.freq + t.ph) * t.amp;
      }
      if (t.x < -160 || t.x > W + 160 || t.y < -120) continue;
      this.targets[n++] = t;
    }
    this.targets.length = n;
  }

  moveCorks(dt, events) {
    let n = 0;
    for (const c of this.corks) {
      c.vy += GRAVITY * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spin * dt;
      let dead = false;
      let hit = false;
      for (const t of this.targets) {
        if (t.dead || t.x < 10 || t.x > W - 10) continue; // nur sichtbare Ziele
        const r = TARGETS[t.kind].r + CORK_R;
        const dx = t.x - c.x;
        const dy = t.y - c.y;
        if (dx * dx + dy * dy > r * r) continue;
        if (t.kind === 'bomb') {
          this.explode(c, t, events);
          hit = true;
          dead = true;
          break;
        }
        this.hit(c, t, events);
        hit = true;
        if (t.kind === 'glass') {
          // Glas bremst den Korken
          c.vx *= 0.75;
          c.vy *= 0.75;
        }
      }
      if (hit) this.targets = this.targets.filter((t) => !t.dead);
      if (dead) continue;
      if (c.y > H + 60 || c.x < -120 || c.x > W + 120) {
        this.landed(c, events);
        continue;
      }
      this.corks[n++] = c;
    }
    this.corks.length = n;
  }

  /** Treffer: Punkte, Kombo, Glück. */
  hit(c, t, events) {
    const b = this.byId[c.owner];
    t.dead = true;
    c.hits++;
    if (c.hits === 1) b.stats.hitShots++;
    if (c.hits === 2) b.stats.multi++;
    b.combo = b.combo && this.t - b.comboT <= COMBO_WINDOW ? b.combo + 1 : 1;
    b.comboT = this.t;
    b.stats.bestCombo = Math.max(b.stats.bestCombo, b.combo);
    b.stats.hits++;
    if (t.kind === 'star') b.stats.stars++;
    if (t.kind === 'glass') b.stats.glasses++;
    if (LUCKY.has(t.kind)) b.stats.lucky++;
    const base = TARGETS[t.kind].points;
    const double = b.lucky > 0 ? 2 : 1;
    const comboBonus = Math.min(4, Math.max(0, b.combo - 2));
    const points = base * double + comboBonus;
    b.score += points;
    if (t.kind === 'clover') b.lucky = LUCKY_TIME;
    events.push({ type: 'hit', id: b.id, kind: t.kind, points, combo: b.combo, double: double > 1, multi: c.hits, x: t.x, y: t.y, color: t.color });
    if (t.tray) {
      const tr = this.trayOf(t);
      if (tr) {
        tr.glasses--;
        if (tr.glasses <= 0) {
          b.score += PYRAMID_BONUS;
          events.push({ type: 'pyramid', id: b.id, points: PYRAMID_BONUS, x: tr.x, y: tr.y - 120 });
        }
      }
    }
  }

  /** Böller: Minuspunkte, Ladehemmung, Kombo weg – die Druckwelle zerplatzt Ziele in der Nähe (ohne Punkte). */
  explode(c, t, events) {
    const b = this.byId[c.owner];
    t.dead = true;
    const lost = Math.min(BOMB_PENALTY, b.score);
    b.score -= lost;
    b.jam = JAM;
    b.combo = 0;
    b.lucky = 0;
    b.stats.bombs++;
    const popped = [];
    for (const o of this.targets) {
      if (o.dead || o === t || o.kind === 'bomb') continue;
      if (Math.hypot(o.x - t.x, o.y - t.y) > BOMB_RADIUS) continue;
      o.dead = true;
      popped.push({ kind: o.kind, x: o.x, y: o.y, color: o.color });
      if (o.tray) {
        const tr = this.trayOf(o);
        if (tr) tr.glasses--;
      }
    }
    events.push({ type: 'boom', id: b.id, lost, x: t.x, y: t.y, popped });
  }

  landed(c, events) {
    if (c.hits > 0) return;
    const b = this.byId[c.owner];
    b.combo = 0;
    events.push({ type: 'miss', id: c.owner, x: Math.max(30, Math.min(W - 30, c.x)) });
  }

  /** Trefferquote 0..1 (Schüsse mit mindestens einem Treffer). */
  accuracy(id) {
    const s = this.byId[id]?.stats;
    return s && s.shots ? s.hitShots / s.shots : 0;
  }

  /** Wer allein führt (mindestens ein Punkt), sonst null. */
  leader() {
    let best = null;
    let tie = false;
    for (const b of this.bottles) {
      if (!best || b.score > best.score) [best, tie] = [b, false];
      else if (b.score === best.score) tie = true;
    }
    return best && best.score > 0 && !tie ? best.id : null;
  }

  /** Platzierung nach Punkten (Gleichstand = gleicher Platz). */
  ranking() {
    const rows = this.bottles.map((b) => ({ id: b.id, score: b.score }));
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
