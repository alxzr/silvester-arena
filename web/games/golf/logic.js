// Neujahrs-Minigolf – Spielablauf (Züge, Schläge, Wertung). Ohne DOM.
import { makeBall, shoot, step, STEP } from './physics.js';
import { rankBy } from '../../shared/util.js';

export const EXTRA_STROKES = 4; // Höchstzahl pro Bahn = Par + 4

export class GolfGame {
  /**
   * @param {{players:{id:string,name:string}[], courses:object[]}} o
   */
  constructor({ players, courses }) {
    this.players = players.map((p) => ({ id: p.id, name: p.name }));
    this.courses = courses;
    this.holeIndex = -1;
    /** strokes[id][hole] */
    this.strokes = Object.fromEntries(this.players.map((p) => [p.id, []]));
    this.inactive = new Set();
    this.phase = 'idle';
    this.time = 0;
    this.acc = 0;
  }

  get course() {
    return this.courses[this.holeIndex];
  }

  get maxStrokes() {
    return this.course.par + EXTRA_STROKES;
  }

  get currentBall() {
    return this.balls?.[this.current];
  }

  /** Nächste Bahn vorbereiten. false = alle Bahnen gespielt. */
  nextHole() {
    this.holeIndex++;
    if (this.holeIndex >= this.courses.length) {
      this.phase = 'done';
      return false;
    }
    this.balls = Object.fromEntries(this.players.map((p) => [p.id, makeBall(this.course.tee)]));
    for (const p of this.players) this.strokes[p.id][this.holeIndex] = 0;
    this.finished = new Set();
    this.pickedUp = new Set(); // Ball aufgehoben (max. Schläge), nicht eingelocht
    // Startspieler rotiert von Bahn zu Bahn
    const n = this.players.length;
    this.order = Array.from({ length: n }, (_, i) => this.players[(i + this.holeIndex) % n].id);
    this.current = null;
    this.phase = 'aim';
    this.advanceTurn(true);
    return true;
  }

  /** Wer ist als Nächstes dran? Reihum unter denen, die noch nicht eingelocht haben. */
  advanceTurn(first = false) {
    const open = this.order.filter((id) => !this.finished.has(id) && !this.inactive.has(id));
    if (open.length === 0) {
      this.finishHole();
      return;
    }
    if (first || this.current === null) {
      this.current = open[0];
    } else {
      const idx = this.order.indexOf(this.current);
      for (let k = 1; k <= this.order.length; k++) {
        const id = this.order[(idx + k) % this.order.length];
        if (open.includes(id)) { this.current = id; break; }
      }
    }
    this.phase = 'aim';
  }

  /** @returns {boolean} ob der Schlag angenommen wurde */
  shoot(playerId, angle, power) {
    if (this.phase !== 'aim' || playerId !== this.current) return false;
    if (!Number.isFinite(angle) || !Number.isFinite(power) || power <= 0) return false;
    shoot(this.balls[playerId], angle, power);
    this.strokes[playerId][this.holeIndex]++;
    this.phase = 'rolling';
    return true;
  }

  /** Zug verfällt (zu langsam / übersprungen): +1 Schlag, nächster ist dran. */
  skipTurn(playerId) {
    if (this.phase !== 'aim' || playerId !== this.current) return false;
    this.strokes[playerId][this.holeIndex]++;
    if (this.strokes[playerId][this.holeIndex] >= this.maxStrokes) {
      this.strokes[playerId][this.holeIndex] = this.maxStrokes;
      this.finished.add(playerId);
      this.pickedUp.add(playerId);
      this.lastPickup = playerId;
    }
    this.advanceTurn();
    return true;
  }

  /**
   * Physik fortschreiben (dt in Sekunden, z. B. Frame-Zeit).
   * @returns {string[]} Ereignisse: 'wall','bump','sunk','water','stopped'
   */
  update(dt) {
    const events = [];
    if (this.phase !== 'rolling') {
      this.time += dt; // Spinner drehen sich weiter
      return events;
    }
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP && this.phase === 'rolling') {
      this.acc -= STEP;
      this.time += STEP;
      const e = step(this.course, this.currentBall, this.time);
      if (!e) continue;
      events.push(e);
      if (e === 'sunk' || e === 'water' || e === 'stopped') this.afterShot(e);
    }
    return events;
  }

  afterShot(event) {
    const id = this.current;
    if (event === 'sunk') this.finished.add(id);
    if (event === 'water') this.strokes[id][this.holeIndex]++; // Strafschlag
    if (!this.finished.has(id) && this.strokes[id][this.holeIndex] >= this.maxStrokes) {
      this.strokes[id][this.holeIndex] = this.maxStrokes;
      this.finished.add(id);
      this.pickedUp.add(id);
      this.lastPickup = id;
    }
    this.acc = 0;
    this.advanceTurn();
  }

  finishHole() {
    for (const p of this.players) {
      if (!this.finished.has(p.id)) this.strokes[p.id][this.holeIndex] = this.maxStrokes;
    }
    this.phase = 'holeDone';
  }

  /** Ist id der Einzige, der auf dieser Bahn noch spielt (alle anderen eingelocht, aufgehoben oder weg)? */
  isLastOpen(id) {
    return !this.finished.has(id) && this.order.every((x) => x === id || this.finished.has(x) || this.inactive.has(x));
  }

  /** Spieler getrennt: wird übersprungen; nicht eingelochte Bahnen zählen das Maximum. */
  dropPlayer(id) {
    this.inactive.add(id);
    if (this.current === id && (this.phase === 'aim' || this.phase === 'rolling')) {
      if (this.phase === 'rolling') {
        const b = this.currentBall;
        b.moving = false;
        b.vx = b.vy = 0;
      }
      this.advanceTurn();
    }
  }

  restorePlayer(id) {
    this.inactive.delete(id);
    if (this.phase === 'aim' && !this.order.filter((x) => !this.finished.has(x) && !this.inactive.has(x)).includes(this.current)) {
      this.advanceTurn();
    }
  }

  total(id) {
    return this.strokes[id].reduce((s, v) => s + (v ?? 0), 0);
  }

  parSoFar() {
    return this.courses.slice(0, this.holeIndex + 1).reduce((s, c) => s + c.par, 0);
  }

  /** Weniger Schläge = besser. */
  ranking() {
    return rankBy(
      this.players.map((p) => ({ id: p.id, score: this.total(p.id) })),
      (a, b) => a.score - b.score,
    );
  }
}
