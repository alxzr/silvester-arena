// Haubenalarm – Spiellogik ohne DOM (testbar): Sittiche hüpfen über Stangen, fangen Futter,
// weichen Böllern aus und dürfen sich gegenseitig auf den Kopf springen. Danach: Pfeif-Finale.
// Mehrere Arenen (datengetrieben), Power-ups, Staubsauger-Alarm und einfache Computer-Sittiche.

export const W = 1920;
export const H = 900;
export const GROUND = 790;

/**
 * Arenen: einseitige Stangen (von unten durchspringen, von oben landen) und Spielelemente.
 *   perches: { x1, x2, y, bounce? (federt), kind? (nur Grafik) }
 *   swings:  Schaukel an (px, py), Seillänge len, Sitzbreite 2·half, Ausschlag amp (rad), Periode (s)
 *   drips:   tropfender Wasserhahn: Tropfen bilden sich bei (x, y) und fallen alle `period` Sekunden
 */
export const ARENAS = {
  room: {
    name: 'Wohnzimmer',
    icon: '🛋️',
    perches: [
      { x1: 210, x2: 720, y: 572 },
      { x1: 1200, x2: 1710, y: 572 },
      { x1: 690, x2: 1230, y: 352 },
    ],
  },
  kitchen: {
    name: 'Küche',
    icon: '🍳',
    perches: [
      { x1: 130, x2: 770, y: 585, kind: 'table' },
      { x1: 380, x2: 540, y: 512, kind: 'bowl' },
      { x1: 1250, x2: 1810, y: 560, kind: 'counter' },
      { x1: 110, x2: 450, y: 345, kind: 'shelf' },
      { x1: 820, x2: 1180, y: 380, kind: 'shelf' },
      { x1: 1560, x2: 1830, y: 330, kind: 'shelf' },
    ],
    drips: [{ x: 1452, y: 432, period: 3.1, phase: 0.6 }],
  },
  balcony: {
    name: 'Balkon',
    icon: '🌙',
    perches: [
      { x1: 150, x2: 520, y: 610, kind: 'box' },
      { x1: 1400, x2: 1770, y: 610, kind: 'box' },
      { x1: 640, x2: 1280, y: 480, kind: 'line', bounce: true },
      { x1: 90, x2: 400, y: 370, kind: 'shelf' },
      { x1: 1520, x2: 1830, y: 370, kind: 'shelf' },
      { x1: 860, x2: 1060, y: 250, kind: 'house' },
    ],
  },
  aviary: {
    name: 'Voliere',
    icon: '🌳',
    perches: [
      { x1: 110, x2: 420, y: 605, kind: 'branch' },
      { x1: 460, x2: 700, y: 475, kind: 'branch' },
      { x1: 140, x2: 410, y: 360, kind: 'branch' },
      { x1: 500, x2: 790, y: 265, kind: 'branch' },
      { x1: 1500, x2: 1810, y: 605, kind: 'branch' },
      { x1: 1220, x2: 1460, y: 475, kind: 'branch' },
      { x1: 1510, x2: 1780, y: 360, kind: 'branch' },
      { x1: 1130, x2: 1420, y: 265, kind: 'branch' },
    ],
    swings: [{ px: 960, py: 40, len: 430, half: 92, amp: 0.4, period: 3.8 }],
  },
};
export const ARENA_IDS = Object.keys(ARENAS);

/** Stangen des Wohnzimmers (Altbestand, z. B. für Tests). */
export const PERCHES = ARENAS.room.perches;

const GRAVITY = 2700;
const JUMP_V = 1280;
const FLAP_V = 860; // ein Flattersprung in der Luft
const GLIDE_MAX = 250; // gedrückt halten = langsam segeln
const RUN = 560;
const ACCEL = 3400;
const FRICTION_GROUND = 3000;
const FRICTION_AIR = 900;
const BOUNCE_V = 1560; // Wäscheleine schleudert hoch
const BOUNCE_MIN = 420; // ab dieser Fallgeschwindigkeit federt die Leine
/** Vogelgröße (Grafik und Trefferzonen). */
export const BIRD_SCALE = 1.2;
const BODY_Y = 50 * BIRD_SCALE; // Körpermitte über den Füßen
const BIRD_HALF = 34 * BIRD_SCALE;
const PICK_R = 62 * BIRD_SCALE;
const STOMP_STUN = 1.1;
const BOOM_STUN = 1.5;
const WET_STUN = 0.6;
const VAC_STUN = 0.9;
const BOOM_R = 175;
const ITEM_LIFE = 4.2;
const FUSE = 1.0;

/** Power-ups: Dauer (s). */
export const POWER = { bell: 8, feather: 8 };
/** Riesenkolben: so viele Körner nacheinander, im Abstand COB_STEP. */
export const COB_SEEDS = 8;
const COB_STEP = 0.3;

/** Staubsauger-Alarm: Vorwarnung und Fahrt quer über den Boden (s). */
export const VAC_WARN = 2.8;
export const VAC_SWEEP = 3.6;
const VAC_REACH = 100; // halbe Breite der Saugdüse
const VAC_HEIGHT = 70; // wer höher hüpft, entkommt
const VAC_LOSS = 2;

export const ITEMS = {
  seed: { points: 1, r: 16 },
  millet: { points: 3, r: 26 },
  gold: { points: 5, r: 26 },
  bomb: { points: 0, r: 22 },
  cob: { points: 0, r: 30, power: true }, // Riesenkolben: Körner über Zeit
  bell: { points: 0, r: 24, power: true }, // Glöckchen: doppelte Punkte
  feather: { points: 0, r: 24, power: true }, // Feder: höher springen, öfter flattern
};
const KINDS = ['seed', 'millet', 'gold', 'bomb', 'cob', 'bell', 'feather'];

export const DURATIONS = [60, 90, 120];

/** Was als Nächstes vom Himmel fällt – später im Spiel mehr Gold und mehr Böller; Power-ups selten. */
export function pickKind(progress, rng = Math.random) {
  const w = { seed: 58, millet: 22, gold: 3 + 5 * progress, bomb: 11 + 9 * progress, cob: 2.2, bell: 1.8, feather: 1.8 };
  let total = 0;
  for (const k of KINDS) total += w[k];
  let r = rng() * total;
  for (const k of KINDS) {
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

/** Zeitpunkte des Staubsauger-Alarms (Beginn der Vorwarnung, s). */
export function vacuumTimes(duration) {
  return duration < 90 ? [Math.round(duration * 0.45)] : [Math.round(duration * 0.34), Math.round(duration * 0.68)];
}

/** Die Stange direkt unter (x, y) – inkl. Boden. */
export function surfaceBelow(x, y, perches = PERCHES) {
  let best = GROUND;
  for (const p of perches) if (x >= p.x1 && x <= p.x2 && p.y >= y - 0.5 && p.y < best) best = p.y;
  return best;
}

/** Arena-Schlüssel aus der Option ('random' → zufällig, möglichst nicht dieselbe wie zuletzt). */
export function resolveArena(choice, rng = Math.random, last = null) {
  if (ARENAS[choice]) return choice;
  const pool = ARENA_IDS.filter((a) => a !== last);
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

/** Wie viele Computer-Sittiche? 'auto': allein → 2, zu zweit → 1, sonst keiner. */
export function botCount(choice, humans) {
  const room = Math.max(0, 4 - humans);
  if (choice === 'auto' || choice == null) return Math.min(room, Math.max(0, 3 - humans));
  return Math.min(room, Math.max(0, Number(choice) || 0));
}

export const BOTS = [
  { id: 'bot1', name: 'Pieps', color: '#9fb4c8' },
  { id: 'bot2', name: 'Krümel', color: '#d9a066' },
];

/** Computer-Sittiche: etwas langsamer, träger und fehlbarer als Menschen. */
const BOT_SPEED = 0.78;
const BOT_THINK = [0.34, 0.26]; // Grundzeit + Zufallsanteil (s)
const BOT_BLUNDER = 0.16;
const BOT_SPOTS_BOMB = 0.72;

const SAY = {
  gold: ['Tschilp!', 'Gold!', 'Mjam!'],
  huff: ['Hey!', 'Frechheit!', 'Na hör mal!'],
  shake: ['Puh!', 'Brrr!', 'Uff!'],
  power: ['Juhu!', 'Tschilp!'],
};

/** Kleiner Zufallsgenerator (für deterministische Computer-Sittiche). */
function seededRng(seed) {
  let s = (Math.floor(seed) % 2147483646) + 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export class TielGame {
  /**
   * @param {{players:{id:string,name:string,color:string}[], duration?:number, rng?:() => number,
   *   arena?:string, bots?:number, vacuum?:boolean}} o
   */
  constructor({ players, duration = 90, rng = Math.random, arena = 'room', bots = 0, vacuum = true }) {
    this.rng = rng;
    this.duration = DURATIONS.includes(duration) ? duration : 90;
    this.arenaId = ARENAS[arena] ? arena : 'room';
    this.arena = ARENAS[this.arenaId];
    this.t = 0;
    this.items = [];
    this.itemSeq = 0;
    this.spawnAcc = 0.6;
    this.sayIdx = 0;
    // Stangen dieser Arena (Kopie, damit Schaukeln sich bewegen können)
    this.perches = this.arena.perches.map((p) => ({ ...p, py: p.y, dx: 0, sag: 0, sagX: 0 }));
    this.swings = (this.arena.swings ?? []).map((s) => {
      const seat = { x1: 0, x2: 0, y: 0, py: 0, dx: 0, moving: true, kind: 'swing', swing: s, angle: 0, sag: 0 };
      this.perches.push(seat);
      return seat;
    });
    this.placeSwings(0, true);
    this.drips = (this.arena.drips ?? []).map((d) => ({ ...d, clock: d.phase, drop: null, splash: 0 }));
    this.vac = { times: vacuum ? vacuumTimes(this.duration) : [], idx: 0, state: 'idle', t: 0, x: -200, dir: 1, hit: new Set(), count: 0 };
    const n = players.length + Math.min(bots, BOTS.length, 4 - players.length);
    const all = [...players, ...BOTS.slice(0, Math.max(0, n - players.length))];
    this.botRng = n > players.length ? seededRng(rng() * 2147483646) : null;
    this.birds = all.map((p, i) => {
      const x = Math.round(W * (i + 1) / (n + 1));
      const bot = i >= players.length;
      return {
        id: p.id, x, y: GROUND, vx: 0, vy: 0, ground: true, on: null, facing: i < n / 2 ? 1 : -1,
        input: { l: false, r: false, j: false }, jumpHeld: false, flapped: false, flaps: 0,
        stun: 0, stunKind: null, happy: 0, eat: 0, walk: 0, flap: 0,
        pow: { bell: 0, feather: 0 }, munch: 0, munchAcc: 0, wet: 0,
        mood: null, say: null, sayCd: 0,
        score: 0, stats: { eaten: 0, gold: 0, stomps: 0, stomped: 0, booms: 0, powers: 0, sucked: 0 },
        away: false, bot, name: p.name, speed: bot ? BOT_SPEED : 1,
        ai: bot ? { think: 0.3 + i * 0.07, goal: null, wander: 0, jumpWish: false } : null,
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
    if (!b || b.bot) return;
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
    for (const b of this.birds) if (!b.bot) b.input = { l: false, r: false, j: false };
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
    this.placeSwings(dt);
    // Nachschub vom Himmel
    this.spawnAcc += spawnRate(this.progress, this.birds.length, this.finalRush) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawn();
    }
    for (const b of this.birds) if (b.bot) this.botControl(b, dt);
    for (const b of this.birds) this.moveBird(b, dt, events);
    this.birdContacts(events);
    this.moveItems(dt, events);
    this.updateDrips(dt, events);
    this.updateVacuum(dt, events);
  }

  /** Schaukeln pendeln; Sitzfläche merkt sich die Verschiebung für Mitfahrer. */
  placeSwings(dt, init = false) {
    for (const seat of this.swings) {
      const s = seat.swing;
      const a = s.amp * Math.sin((2 * Math.PI * this.t) / s.period);
      const cx = s.px + s.len * Math.sin(a);
      const cy = s.py + s.len * Math.cos(a);
      const oldCx = (seat.x1 + seat.x2) / 2;
      seat.dx = init ? 0 : cx - oldCx;
      seat.py = init ? cy : seat.y;
      seat.angle = a;
      seat.x1 = cx - s.half;
      seat.x2 = cx + s.half;
      seat.y = cy;
    }
    for (const p of this.perches) if (p.sag > 0) p.sag = Math.max(0, p.sag - dt);
  }

  spawn(kind = pickKind(this.progress, this.rng), x = 110 + this.rng() * (W - 220)) {
    // Power-ups nie doppelt: liegt schon eins (oder wirkt noch), gibt's stattdessen ein Korn
    if (ITEMS[kind]?.power && (this.items.some((it) => ITEMS[it.kind].power) || this.birds.some((b) => b.pow.bell > 0 || b.pow.feather > 0 || b.munch > 0))) kind = 'seed';
    const it = {
      id: ++this.itemSeq, kind, x, y: -40, vx: 0, vy: 120 + this.rng() * 80,
      sway: this.rng() * Math.PI * 2, spin: (this.rng() - 0.5) * 3, rot: this.rng() * 6,
      landed: false, on: null, life: ITEM_LIFE + (ITEMS[kind].power ? 1.5 : 0), fuse: kind === 'bomb' ? null : undefined, fromSky: true,
    };
    this.items.push(it);
    return it;
  }

  /** Landestelle zwischen prevY und y: { y, perch } (perch null = Boden) oder null. */
  landing(x, prevY, y) {
    let best = null;
    let by = Infinity;
    if (y >= GROUND && prevY <= GROUND + 0.5) by = GROUND;
    for (const p of this.perches) {
      if (x < p.x1 || x > p.x2 || y < p.y || prevY > Math.max(p.y, p.py) + 0.5) continue;
      if (p.y < by) {
        by = p.y;
        best = p;
      }
    }
    return by === Infinity ? null : { y: by, perch: best };
  }

  emote(b, kind, dur, sayList = SAY[kind]) {
    b.mood = { kind, t: dur, dur };
    if (sayList && b.sayCd <= 0) {
      b.say = { text: sayList[this.sayIdx++ % sayList.length], t: 1.5 };
      b.sayCd = 4.5;
      return true;
    }
    return false;
  }

  moveBird(b, dt, events) {
    b.happy = Math.max(0, b.happy - dt);
    b.eat = Math.max(0, b.eat - dt);
    b.wet = Math.max(0, b.wet - dt);
    b.sayCd = Math.max(0, b.sayCd - dt);
    for (const k of ['bell', 'feather']) {
      if (b.pow[k] > 0) {
        b.pow[k] = Math.max(0, b.pow[k] - dt);
        if (!b.pow[k]) events.push({ type: 'powerEnd', id: b.id, power: k });
      }
    }
    if (b.mood) {
      b.mood.t -= dt;
      if (b.mood.t <= 0) b.mood = null;
    }
    if (b.say) {
      b.say.t -= dt;
      if (b.say.t <= 0) b.say = null;
    }
    // Riesenkolben knabbern: Korn um Korn, solange niemand stört
    if (b.munch > 0) {
      b.munchAcc += dt;
      b.eat = 0.12;
      while (b.munchAcc >= COB_STEP && b.munch > 0) {
        b.munchAcc -= COB_STEP;
        b.munch--;
        const pts = b.pow.bell > 0 ? 2 : 1;
        b.score += pts;
        events.push({ type: 'munch', id: b.id, points: pts, x: b.x, y: b.y - 110 * BIRD_SCALE, left: b.munch });
      }
    }
    if (b.stun > 0) {
      b.stun = Math.max(0, b.stun - dt);
      b.jumpHeld = b.input.j; // nach dem Aufwachen nicht sofort springen
      if (!b.stun) {
        const kind = b.stunKind === 'stomp' ? 'huff' : 'shake';
        if (this.emote(b, kind, kind === 'huff' ? 1.0 : 0.7)) events.push({ type: 'say', id: b.id, text: b.say.text });
        b.stunKind = null;
      }
    }
    // Mitfahren auf der Schaukel
    if (b.ground && b.on?.moving) {
      b.x += b.on.dx;
      b.y = b.on.y;
    }
    const stunned = b.stun > 0;
    const inp = stunned ? { l: false, r: false, j: false } : b.input;
    const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    const run = RUN * b.speed;
    if (dir) {
      b.facing = dir;
      b.vx += dir * ACCEL * dt;
      b.vx = Math.max(-run, Math.min(run, b.vx));
    } else {
      const f = (b.ground ? FRICTION_GROUND : FRICTION_AIR) * dt;
      b.vx = Math.abs(b.vx) <= f ? 0 : b.vx - Math.sign(b.vx) * f;
    }
    // Springen (Flanke), in der Luft flattern (mit Feder dreimal), gedrückt halten = segeln
    const feather = b.pow.feather > 0;
    if (inp.j && !b.jumpHeld) {
      if (b.ground) {
        b.vy = -JUMP_V * (feather ? 1.12 : 1) * (b.on?.bounce ? 1.2 : 1);
        if (b.on?.bounce) {
          b.on.sag = 0.3;
          b.on.sagX = b.x;
        }
        b.ground = false;
        b.on = null;
        b.flapped = false;
        b.flaps = 0;
        events.push({ type: 'jump', id: b.id });
      } else if (b.flaps < (feather ? 3 : 1)) {
        b.vy = Math.min(b.vy, -FLAP_V);
        b.flaps++;
        b.flapped = b.flaps >= (feather ? 3 : 1);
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
      const land = this.landing(b.x, prevY, b.y);
      if (land) {
        const p = land.perch;
        if (p?.bounce && b.vy > BOUNCE_MIN && !stunned) {
          // Wäscheleine: federt zurück nach oben
          b.y = land.y;
          b.vy = -BOUNCE_V;
          b.flapped = false;
          b.flaps = 0;
          p.sag = 0.35;
          p.sagX = b.x;
          b.on = null;
          events.push({ type: 'bounce', id: b.id, x: b.x, y: land.y });
        } else {
          b.y = land.y;
          b.vy = 0;
          b.ground = true;
          b.on = p;
          b.flapped = false;
          b.flaps = 0;
        }
      }
    }
    if (!b.ground) b.on = null;
    if (b.ground && Math.abs(b.vx) > 20) b.walk += dt * Math.abs(b.vx) / 60;
  }

  stunBird(b, secs, kind) {
    b.stun = Math.max(b.stun, secs);
    b.stunKind = kind;
    b.munch = 0; // Knabbern unterbrochen – der Rest ist weg
    b.mood = null;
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
          a.flaps = 0;
          a.happy = 0.8;
          this.stunBird(v, STOMP_STUN, 'stomp');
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
  loseSeeds(b, n, scatter = true) {
    const lost = Math.min(n, b.score);
    b.score -= lost;
    if (!scatter) return lost;
    for (let i = 0; i < lost; i++) {
      this.items.push({
        id: ++this.itemSeq, kind: 'seed', x: b.x, y: b.y - 80 * BIRD_SCALE, vx: (this.rng() - 0.5) * 700, vy: -520 - this.rng() * 260,
        sway: 0, spin: (this.rng() - 0.5) * 12, rot: 0, landed: false, on: null, life: ITEM_LIFE, fromSky: false, grace: 0.45, lostBy: b.id,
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
          const land = this.landing(it.x, prevY, it.y);
          if (land) {
            it.y = land.y;
            it.on = land.perch;
            it.landed = true;
            it.vx = 0;
            it.vy = 0;
            if (it.kind === 'bomb') it.fuse = FUSE;
          }
        }
      } else {
        if (it.on?.moving) {
          it.x += it.on.dx;
          it.y = it.on.y;
        }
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
        this.eat(eater, it, events);
        continue;
      }
      keep.push(it);
    }
    this.items = keep;
  }

  eat(b, it, events) {
    const def = ITEMS[it.kind];
    b.stats.eaten += 1;
    b.eat = 0.25;
    if (def.power) {
      b.stats.powers++;
      b.happy = 1.2;
      if (it.kind === 'cob') {
        b.munch += COB_SEEDS;
        b.munchAcc = 0;
      } else b.pow[it.kind] = POWER[it.kind];
      const said = this.emote(b, 'dance', 0.8, SAY.power);
      events.push({ type: 'power', id: b.id, kind: it.kind, x: it.x, y: it.y });
      if (said) events.push({ type: 'say', id: b.id, text: b.say.text });
      return;
    }
    const pts = def.points * (b.pow.bell > 0 ? 2 : 1);
    b.score += pts;
    if (it.kind === 'gold') {
      b.stats.gold++;
      if (this.emote(b, 'dance', 1.2)) events.push({ type: 'say', id: b.id, text: b.say.text });
    }
    b.happy = it.kind === 'seed' ? 0.45 : 1.1;
    events.push({ type: 'eat', id: b.id, kind: it.kind, points: pts, double: b.pow.bell > 0, x: it.x, y: it.y, stolen: it.lostBy && it.lostBy !== b.id ? it.lostBy : null });
  }

  explode(it, events) {
    const hit = [];
    for (const b of this.birds) {
      const d = Math.hypot(b.x - it.x, b.y - BODY_Y - it.y);
      if (d > BOOM_R) continue;
      const s = Math.sign(b.x - it.x) || (this.rng() < 0.5 ? -1 : 1);
      this.stunBird(b, BOOM_STUN, 'boom');
      b.vx = s * 620;
      b.vy = -760;
      b.ground = false;
      b.on = null;
      b.stats.booms++;
      const lost = this.loseSeeds(b, 2);
      hit.push({ id: b.id, lost });
    }
    events.push({ type: 'boom', x: it.x, y: it.y, hit });
  }

  /** Tropfender Wasserhahn (Küche): Tropfen bildet sich sichtbar, fällt, macht nass und löscht Böller. */
  updateDrips(dt, events) {
    for (const d of this.drips) {
      d.splash = Math.max(0, d.splash - dt);
      if (!d.drop) {
        d.clock += dt;
        if (d.clock >= d.period) {
          d.clock = 0;
          d.drop = { x: d.x, y: d.y + 10, vy: 0 };
        }
        continue;
      }
      const dr = d.drop;
      const prevY = dr.y;
      dr.vy += GRAVITY * 0.8 * dt;
      dr.y += dr.vy * dt;
      const bird = this.birds.find((b) => Math.abs(b.x - dr.x) < 34 * BIRD_SCALE && dr.y > b.y - 125 * BIRD_SCALE && dr.y < b.y);
      if (bird) {
        d.drop = null;
        d.splash = 0.4;
        d.splashY = dr.y;
        if (bird.stun <= 0) {
          this.stunBird(bird, WET_STUN, 'wet');
          bird.wet = 1.6;
          events.push({ type: 'splash', id: bird.id, x: dr.x, y: dr.y });
        }
        continue;
      }
      const bomb = this.items.find((it) => it.kind === 'bomb' && Math.abs(it.x - dr.x) < 36 && dr.y > it.y - 50 && dr.y <= it.y + 4);
      if (bomb) {
        this.items = this.items.filter((it) => it !== bomb);
        d.drop = null;
        d.splash = 0.4;
        d.splashY = bomb.y;
        events.push({ type: 'fizzle', x: bomb.x, y: bomb.y });
        continue;
      }
      const land = this.landing(dr.x, prevY, dr.y);
      if (land) {
        d.drop = null;
        d.splash = 0.4;
        d.splashY = land.y;
        events.push({ type: 'drip', x: dr.x, y: land.y });
      }
    }
  }

  /** Staubsauger-Alarm: Vorwarnung, dann fährt die Düse über den Boden. Wer unten bleibt, verliert Körner. */
  updateVacuum(dt, events) {
    const v = this.vac;
    if (v.state === 'idle') {
      if (v.idx < v.times.length && this.t >= v.times[v.idx] && this.left > VAC_WARN + VAC_SWEEP + 1) {
        v.idx++;
        v.state = 'warn';
        v.t = VAC_WARN;
        v.dir = v.count % 2 ? -1 : 1;
        v.count++;
        v.x = v.dir > 0 ? -220 : W + 220;
        v.hit = new Set();
        events.push({ type: 'vacWarn', dir: v.dir });
      }
      return;
    }
    v.t -= dt;
    if (v.state === 'warn') {
      if (v.t <= 0) {
        v.state = 'sweep';
        v.t = VAC_SWEEP;
        events.push({ type: 'vacStart', dir: v.dir });
      }
      return;
    }
    // Fahrt: von einem Rand zum anderen
    const span = W + 440;
    v.x = (v.dir > 0 ? -220 : W + 220) + v.dir * span * (1 - Math.max(0, v.t) / VAC_SWEEP);
    for (const b of this.birds) {
      if (v.hit.has(b.id) || b.on || b.y < GROUND - VAC_HEIGHT || Math.abs(b.x - v.x) > VAC_REACH) continue;
      v.hit.add(b.id);
      const lost = this.loseSeeds(b, VAC_LOSS, false);
      this.stunBird(b, VAC_STUN, 'vac');
      b.vx = v.dir * 520;
      b.vy = -820;
      b.ground = false;
      b.stats.sucked++;
      events.push({ type: 'suck', id: b.id, lost, x: b.x, y: b.y - 60 });
    }
    // Futter am Boden wird mit eingesaugt
    this.items = this.items.filter((it) => !(it.landed && !it.on && Math.abs(it.x - v.x) < VAC_REACH));
    if (v.t <= 0) {
      v.state = 'idle';
      events.push({ type: 'vacEnd' });
    }
  }

  // ---- Computer-Sittiche ----------------------------------------------------------------------

  /** Einfache, faire KI: denkt nur alle paar Zehntelsekunden nach, läuft etwas langsamer, irrt sich manchmal. */
  botControl(b, dt) {
    const ai = b.ai;
    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = BOT_THINK[0] + this.botRng() * BOT_THINK[1];
      this.botThink(b);
    }
    const inp = { l: false, r: false, j: false };
    if (b.stun <= 0 && ai.goal) {
      const g = ai.goal;
      let tx = g.x;
      // Ziel liegt tiefer, aber wir stehen auf derselben Stange darüber → zur Kante laufen und runterhüpfen
      if (b.on && g.y > b.y + 40 && g.x >= b.on.x1 - 20 && g.x <= b.on.x2 + 20) tx = b.x - b.on.x1 < b.on.x2 - b.x ? b.on.x1 - 60 : b.on.x2 + 60;
      const dx = tx - b.x;
      if (Math.abs(dx) > (g.flee ? 4 : 22)) {
        inp.l = dx < 0;
        inp.r = dx > 0;
      }
      const higher = g.y < b.y - 45;
      if (higher && b.ground && Math.abs(dx) < (g.y < b.y - 260 ? 140 : 300)) ai.jumpWish = true;
      if (!b.ground && higher && b.vy > -160 && !b.flapped) ai.jumpWish = true;
      if (g.jump && b.ground) ai.jumpWish = true;
    }
    // Sprung als Flanke: einen Schritt drücken, dann loslassen (ist die Taste noch „unten“, erst im nächsten Schritt)
    if (ai.jumpWish && !b.input.j) {
      inp.j = true;
      ai.jumpWish = false;
    }
    b.input = inp;
  }

  botThink(b) {
    const ai = b.ai;
    const r = this.botRng;
    if (ai.wander > 0) {
      ai.wander--;
      return;
    }
    // Fehler: ab und zu kurz trödeln oder in die falsche Richtung laufen
    if (r() < BOT_BLUNDER) {
      ai.wander = 1 + Math.floor(r() * 3);
      ai.goal = r() < 0.5 ? null : { x: Math.max(80, Math.min(W - 80, b.x + (r() < 0.5 ? -1 : 1) * 260)), y: b.y };
      return;
    }
    // Böller in der Nähe: weg da (meistens bemerkt)
    const bomb = this.items.find((it) => it.kind === 'bomb' && Math.abs(it.x - b.x) < 260 && (it.landed ? Math.abs(it.y - b.y) < 140 : it.y < b.y && it.y > b.y - 520));
    if (bomb && r() < BOT_SPOTS_BOMB) {
      const away = Math.sign(b.x - bomb.x) || 1;
      const x = b.x + away * 340;
      ai.goal = { x: x < 80 || x > W - 80 ? b.x - away * 340 : x, y: b.y, flee: true, jump: bomb.landed && Math.abs(bomb.x - b.x) < 120 };
      return;
    }
    // Staubsauger: auf die nächste Stange flüchten
    if (this.vac.state !== 'idle' && !b.on) {
      const p = this.nearestPerch(b.x, GROUND - 260);
      if (p) {
        ai.goal = { x: Math.max(p.x1 + 40, Math.min(p.x2 - 40, b.x)), y: p.y - 1 };
        return;
      }
    }
    // Futter: das lohnendste in der Nähe
    let best = null;
    let bestCost = Infinity;
    const vacOn = this.vac.state !== 'idle';
    for (const it of this.items) {
      if (it.kind === 'bomb' || it.grace || (vacOn && !it.on && it.y > GROUND - 120)) continue;
      const up = b.y - it.y;
      if (up > 380) continue;
      const value = ITEMS[it.kind].power ? 5 : ITEMS[it.kind].points;
      const cost = Math.abs(it.x - b.x) + Math.max(0, up) * 1.4 - value * 70 + (it.landed ? 0 : 60) + r() * 120;
      if (cost < bestCost) {
        bestCost = cost;
        best = it;
      }
    }
    ai.goal = best ? { x: best.x, y: best.y } : null;
  }

  nearestPerch(x, minY) {
    let best = null;
    let bd = Infinity;
    for (const p of this.perches) {
      if (p.y < minY || p.moving) continue;
      const d = x < p.x1 ? p.x1 - x : x > p.x2 ? x - p.x2 : 0;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Platzierung nach Punkten (Gleichstand = gleicher Platz). humans: Computer-Sittiche weglassen. */
  ranking(extra = {}, { humans = false } = {}) {
    const rows = this.birds.filter((b) => !humans || !b.bot).map((b) => ({ id: b.id, score: b.score + (extra[b.id] ?? 0), bot: b.bot }));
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
