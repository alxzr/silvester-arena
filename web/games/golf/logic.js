// Neujahrs-Minigolf – Spielablauf (Züge, Schläge, Wertung). Ohne DOM.
import { makeBall, shoot, markRest, step, collideBalls, freeSpot, onBall, STEP } from './physics.js';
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
    this.inPlay = new Set(); // Bälle auf der Bahn: ab dem ersten Schlag, bis sie drin oder aufgehoben sind – nur sie stoßen sich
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
    this.fromTee = !this.inPlay.has(playerId);
    this.inPlay.add(playerId);
    this.live = this.players.map((p) => p.id).filter((id) => this.inPlay.has(id)); // wer in diesem Schlag stoßen kann
    this.liveBalls = this.live.map((id) => this.balls[id]);
    this.wet = []; // im Wasser gelandet: liegt erst wieder da, wenn alles ruht
    this.liveBalls.forEach(markRest); // fremde Bälle kommen nach Wasser dorthin zurück, wo sie jetzt liegen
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
      this.pickUp(playerId);
    }
    this.advanceTurn();
    return true;
  }

  /** Maximum erreicht: Ball aufheben, er liegt niemandem mehr im Weg. */
  pickUp(id) {
    this.strokes[id][this.holeIndex] = this.maxStrokes;
    this.finished.add(id);
    this.pickedUp.add(id);
    this.inPlay.delete(id);
    this.balls[id].off = true;
    this.lastPickup = id;
  }

  /**
   * Physik fortschreiben (dt in Sekunden, z. B. Frame-Zeit). Der Zug endet, wenn alle Bälle liegen.
   * @returns {{type:string, id:string, hit:number, other?:string, x?:number, y?:number}[]} Ereignisse je Ball: type wie in
   *   step() (physics.js), dazu 'ball' = id trifft other bei x/y; hit: Härte des Aufpralls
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
      this.tick(events);
    }
    return events;
  }

  tick(events) {
    const { course, live, liveBalls } = this;
    liveBalls.forEach((ball, i) => {
      if (!ball.moving) return;
      const type = step(course, ball, this.time, STEP, liveBalls);
      if (!type) return;
      events.push({ type, id: live[i], hit: ball.hit });
      if (type === 'sunk') {
        this.finished.add(live[i]); // auch ein fremder Ball ist drin – mit seiner bisherigen Schlagzahl
        this.inPlay.delete(live[i]);
      }
      if (type === 'water') {
        if (live[i] === this.current) this.strokes[live[i]][this.holeIndex]++; // Strafschlag nur für den eigenen Schlag
        ball.off = true;
        this.wet.push(live[i]);
      }
    });
    for (let i = 0; i < live.length; i++) {
      for (let k = i + 1; k < live.length; k++) {
        const [a, b] = [liveBalls[i], liveBalls[k]];
        if (a.sunk || b.sunk || a.off || b.off) continue;
        const hit = collideBalls(course, a, b);
        if (hit) events.push({ type: 'ball', id: live[i], other: live[k], hit, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }
    if (!liveBalls.some((b) => b.moving)) this.afterShot();
  }

  /** Alle Bälle liegen: aufräumen, Höchstzahl prüfen, weiter zum Nächsten. */
  afterShot() {
    const id = this.current;
    this.settle();
    if (!this.finished.has(id) && this.strokes[id][this.holeIndex] >= this.maxStrokes) this.pickUp(id);
    this.acc = 0;
    this.advanceTurn();
  }

  /** Nasse Bälle zurücklegen; danach liegt keiner auf einem anderen und keiner auf dem Abschlag, solange dort noch jemand wartet. */
  settle() {
    for (const id of this.wet) {
      const ball = this.balls[id];
      if (id === this.current && this.fromTee) this.inPlay.delete(id); // zurück am Abschlag
      else this.makeRoom(ball);
      ball.off = false;
    }
    const waiting = this.players.some((p) => !this.inPlay.has(p.id) && !this.finished.has(p.id));
    for (const id of this.live) if (this.inPlay.has(id)) this.makeRoom(this.balls[id], waiting);
  }

  /** Liegt der Ball auf einem anderen (oder auf dem besetzten Abschlag), kommt er an die nächste freie Stelle. */
  makeRoom(ball, teeTaken = false) {
    const others = this.players.filter((p) => this.inPlay.has(p.id)).map((p) => this.balls[p.id]);
    if (teeTaken) others.push(makeBall(this.course.tee));
    if (!onBall(others, ball, ball.x, ball.y, -0.01)) return;
    const p = freeSpot(this.course, [ball.x, ball.y], ball, others, 1600);
    if (p) [ball.x, ball.y] = p;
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
    // Mitten im Rollen läuft der Schlag zu Ende; danach ist ohnehin der Nächste dran
    if (this.current === id && this.phase === 'aim') this.advanceTurn();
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
