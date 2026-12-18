// Neujahrs-Minigolf – TV-Seite (Darstellung, Ablauf, Handy-Steuerung).
import { GolfGame } from './logic.js';
import { COURSES, pickHoles } from './courses.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { topOf } from '../../core/highlights.js';
import { FIELD, BALL_R, HOLE_R, PORTAL_R, spinnerSegment } from './physics.js';
import { esc } from '../../tv/dom.js';

const HOLE_COUNTS = [3, 6, 9, 12];
const INTRO_MS = 2200;
const CARD_MS = 6000;
const TURN_MS = 60_000;
const UNLOCK_GRACE_MS = 15_000; // so lange wartet ein Zug auf ein gesperrtes Handy, bevor übersprungen wird

export default {
  id: 'golf',
  title: 'Neujahrs-Minigolf',
  icon: '⛳',
  blurb: 'Zurückziehen, zielen, loslassen – wer braucht die wenigsten Schläge?',
  rules: ["Wer dran ist, zieht am Handy zurück wie eine Steinschleuder – loslassen schlägt.", "Je weiter zurück, desto fester. Eis rutscht, Schnee bremst, Portale beamen.", "Wer die wenigsten Schläge braucht, gewinnt."],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    {
      key: 'holes',
      label: 'Bahnen',
      choices: [{ value: 3, label: '3 (kurz)' }, { value: 6, label: '6' }, { value: 9, label: '9' }, { value: 12, label: '12 (alle)' }],
      default: 6,
    },
  ],
  create: (ctx) => new GolfTv(ctx),
};

class GolfTv {
  constructor(ctx) {
    this.ctx = ctx;
    const n = HOLE_COUNTS.includes(ctx.options.holes) ? ctx.options.holes : 6;
    const name = (i) => COURSES[i].name;
    const set = pickHoles(n, Math.random, (group, need) => {
      const fresh = freshPool('golf', group.map(name), (x) => x, need);
      return group.filter((i) => fresh.includes(name(i)));
    });
    markUsed('golf', set.map(name));
    this.logic = new GolfGame({ players: ctx.players, courses: set.map((i) => COURSES[i]) });
    this.colors = Object.fromEntries(ctx.players.map((p) => [p.id, p.color]));
    this.names = Object.fromEntries(ctx.players.map((p) => [p.id, p.name]));
    this.aim = null;
    this.turnSeq = 0;
    this.stage = 'intro'; // intro | play | card
  }

  hasPlayer(id) {
    return id in this.logic.strokes;
  }

  start() {
    this.buildDom();
    this.ctx.loop((dt, now) => {
      this.update(dt);
      this.draw(now / 1000);
    });
    this.nextHole();
  }

  destroy() {}

  /** Zwischenbildschirm-Timer (Bahn-Intro, Scorekarte) über die pausierbare Spieluhr. */
  later(ms, fn) {
    this.cancelStage?.();
    this.cancelStage = this.ctx.after(ms, fn);
  }

  /** Spielleitung: Intro/Karte überspringen bzw. Zug des aktuellen Spielers (+1 Schlag). */
  onSkip() {
    if (this.stage === 'intro') return this.beginPlay();
    if (this.stage === 'card') return this.nextHole();
    if (this.waitingFor) return this.giveUpWaiting();
    if (this.logic.phase === 'aim') this.timeoutTurn('wurde übersprungen');
  }

  timeoutTurn(why = 'war zu langsam') {
    const l = this.logic;
    const id = l.current;
    if (this.stage !== 'play' || l.phase !== 'aim' || !id) return;
    if (l.skipTurn(id)) {
      this.ctx.toast(`${esc(this.names[id])} ${why} – +1 Schlag`);
      this.ctx.sound.wrong();
      this.onTurnChange();
    }
  }

  /** Asse (Einlochen mit dem ersten Schlag) und die meisten Birdies. */
  highlights() {
    const l = this.logic;
    const aces = {};
    const birdies = {};
    for (const p of l.players) {
      const s = l.strokes[p.id] ?? [];
      aces[p.id] = s.filter((n) => n === 1).length;
      birdies[p.id] = s.filter((n, i) => n > 0 && l.courses[i] && n < l.courses[i].par).length;
    }
    const name = (id) => l.players.find((p) => p.id === id)?.name ?? '?';
    const out = topOf(aces).map((id) => ({ id, icon: '⛳', title: 'Ass!', text: `${name(id)} lochte mit dem ersten Schlag ein${aces[id] > 1 ? ` – ${aces[id]}×` : ''}` }));
    if (!out.length) out.push(...topOf(birdies).map((id) => ({ id, icon: '🐦', title: 'Birdie-König', text: `${name(id)}: ${birdies[id]}× unter Par` })));
    return out;
  }

  // ---- Ablauf ----
  nextHole() {
    this.refs.card.hidden = true;
    if (!this.logic.nextHole()) {
      const ranking = this.logic.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} Schläge` }));
      return this.ctx.finish(ranking, this.highlights());
    }
    this.renderStatic();
    this.stage = 'intro';
    const c = this.logic.course;
    this.banner(`Bahn ${this.logic.holeIndex + 1} · Par ${c.par}`);
    this.renderHead();
    this.syncEveryone();
    this.later(INTRO_MS, () => this.beginPlay());
  }

  beginPlay() {
    this.stage = 'play';
    this.rolling = false; // vom letzten Schlag der vorigen Bahn übrig → sonst doppelter Zugwechsel
    this.lastCurrent = null;
    this.onTurnChange();
  }

  /**
   * Ist das Handy des Spielers am Zug weg (meist: Display gesperrt), groß auf dem TV Bescheid geben
   * und kurz warten – erst dann überspringen. Wer übersprungen wurde, bleibt es bis zur Rückkehr.
   */
  waitForPlayer(id) {
    this.cancelTurn?.();
    this.cancelGrace?.();
    this.waitingFor = id;
    this.showWait(`📱 ${this.names[id]}, du bist dran – Handy entsperren!`);
    this.cancelGrace = this.ctx.after(UNLOCK_GRACE_MS, () => this.giveUpWaiting());
  }

  giveUpWaiting() {
    const id = this.waitingFor;
    this.stopWaiting();
    if (!id) return;
    this.ctx.toast(`${esc(this.names[id])} wird übersprungen, bis das Handy wieder da ist`);
    this.logic.dropPlayer(id);
    this.onTurnChange();
  }

  stopWaiting() {
    this.cancelGrace?.();
    this.cancelGrace = null;
    this.waitingFor = null;
    this.showWait(null);
  }

  showWait(text) {
    if (!this.waitEl) {
      this.waitEl = document.createElement('div');
      this.waitEl.className = 'golf-wait';
      this.refs.banners.parentNode.appendChild(this.waitEl);
    }
    this.waitEl.hidden = !text;
    if (text) this.waitEl.textContent = text;
  }

  update(dt) {
    const l = this.logic;
    const events = l.update(dt);
    for (const e of events) {
      if (e === 'wall') this.ctx.sound.wall();
      if (e === 'bump') this.ctx.sound.bump();
      if (e === 'portal') this.ctx.sound.whistle();
      if (e === 'water') {
        this.ctx.sound.splash();
        this.banner('Platsch! 💦 +1');
      }
      if (e === 'sunk') {
        this.ctx.sound.sunk();
        const id = this.sunkPlayer;
        const strokes = l.strokes[id][l.holeIndex];
        this.banner(sunkLabel(strokes, l.course.par), this.colors[id]);
      }
    }
    if (this.stage === 'play') {
      if (l.phase === 'holeDone') return this.showCard();
      // Ball liegt still (oder Spieler gewechselt) → nächster Zug
      if (l.phase === 'aim' && (this.rolling || l.current !== this.lastCurrent)) {
        this.rolling = false;
        this.onTurnChange();
      }
    }
  }

  onTurnChange() {
    const l = this.logic;
    if (l.phase === 'holeDone') return this.showCard();
    if (l.lastPickup) {
      this.ctx.toast(`${esc(this.names[l.lastPickup])} hebt den Ball auf (max. ${l.maxStrokes} Schläge)`);
      l.lastPickup = null;
    }
    this.lastCurrent = l.current;
    this.sunkPlayer = l.current;
    this.aim = null;
    this.turnSeq++;
    this.stopWaiting();
    if (l.current && !this.ctx.isConnected(l.current) && this.anyoneOnline()) {
      this.renderHead();
      this.syncEveryone();
      return this.waitForPlayer(l.current);
    }
    // Wer nicht schlägt, verliert nach TURN_MS einen Schlag (niemand blockiert das Spiel)
    this.cancelTurn?.();
    this.turnDeadline = this.ctx.now() + TURN_MS;
    this.cancelTurn = this.ctx.after(TURN_MS, () => this.timeoutTurn());
    this.renderHead();
    this.syncEveryone();
  }

  showCard() {
    if (this.stage === 'card') return;
    this.stopWaiting();
    this.stage = 'card';
    this.renderCard();
    this.refs.card.hidden = false;
    this.cancelTurn?.();
    this.syncEveryone();
    this.later(CARD_MS, () => this.nextHole());
  }

  // ---- Handy-Nachrichten ----
  onMessage(id, msg) {
    const l = this.logic;
    if (this.stage !== 'play' || id !== l.current || l.phase !== 'aim') return;
    const angle = Number(msg.angle);
    const power = Math.max(0, Math.min(1, Number(msg.power)));
    if (msg.action === 'aim') {
      this.aim = Number.isFinite(angle) && power > 0.01 ? { angle, power } : null;
    } else if (msg.action === 'shoot') {
      if (l.shoot(id, angle, power)) {
        this.ctx.sound.hit(power);
        this.aim = null;
        this.sunkPlayer = id;
        this.rolling = true;
        this.cancelTurn?.();
        this.renderHead();
        this.syncPlayer(id);
      }
    }
  }

  anyoneOnline() {
    return this.logic.players.some((p) => this.ctx.isConnected(p.id));
  }

  onPlayerLeft(id) {
    // Ist niemand mehr da, pausiert das Gerüst – dann nicht alle Bahnen „durchspielen“.
    if (!this.anyoneOnline()) return;
    // Am Zug und zielt gerade → kurz warten (Handy gesperrt?). Sonst merkt es der nächste Zug.
    if (this.stage === 'play' && this.logic.current === id && this.logic.phase === 'aim') {
      this.renderHead();
      this.waitForPlayer(id);
    } else this.renderHead();
  }

  onPlayerReturned(id) {
    this.logic.restorePlayer(id);
    if (this.waitingFor === id) {
      this.stopWaiting();
      if (this.stage === 'play') return this.onTurnChange();
    }
    if (this.stage === 'play' && this.logic.current !== this.lastCurrent) this.onTurnChange();
    else if (this.stage === 'play' && this.logic.phase === 'aim' && !this.waitingFor && this.logic.current && !this.ctx.isConnected(this.logic.current)) {
      // Am Zug ist jemand, dessen Handy weg ist (z. B. alle waren gesperrt, andere kommen zuerst zurück)
      this.renderHead();
      this.syncEveryone();
      this.waitForPlayer(this.logic.current);
    } else {
      this.renderHead();
      this.syncPlayer(id);
    }
  }

  syncEveryone() {
    for (const id of Object.keys(this.logic.strokes)) this.syncPlayer(id);
  }

  syncPlayer(id) {
    const l = this.logic;
    const base = {
      type: 'view',
      hole: l.holeIndex + 1,
      holes: l.courses.length,
      par: l.course?.par,
      strokes: l.strokes[id][l.holeIndex] ?? 0,
      total: l.total(id),
    };
    if (this.stage === 'play' && l.current === id && l.phase === 'aim') {
      return this.ctx.send(id, { ...base, view: 'golf.aim', turn: this.turnSeq, remaining: this.turnDeadline - this.ctx.now(), turnMs: TURN_MS });
    }
    let text;
    if (this.stage === 'intro') text = `Bahn ${base.hole}: ${l.course.name}`;
    else if (this.stage === 'card') text = 'Zwischenstand auf dem Fernseher';
    else if (l.current === id) text = 'Der Ball rollt …';
    else if (l.pickedUp?.has(id)) text = 'Ball aufgehoben – warte auf die anderen …';
    else if (l.finished?.has(id)) text = 'Eingelocht! Warte auf die anderen …';
    else text = `${this.names[l.current] ?? '…'} ist dran`;
    return this.ctx.send(id, { ...base, view: 'golf.wait', text, color: this.colors[l.current] ?? null });
  }

  // ---- Darstellung ----
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="golf">
        <div class="game-head">
          <span class="title">⛳ Neujahrs-Minigolf</span>
          <span class="sub" data-ref="hole"></span>
          <span class="right" data-ref="players"></span>
        </div>
        <canvas class="course" width="${FIELD.w}" height="${FIELD.h}"></canvas>
        <div class="card panel" data-ref="card" hidden></div>
        <div data-ref="banners"></div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    this.canvas = this.ctx.stage.querySelector('canvas.course');
    this.g = this.canvas.getContext('2d');
    this.staticLayer = document.createElement('canvas');
    this.staticLayer.width = FIELD.w;
    this.staticLayer.height = FIELD.h;
  }

  renderHead() {
    const l = this.logic;
    const c = l.course;
    if (!c) return;
    this.refs.hole.textContent = `Bahn ${l.holeIndex + 1}/${l.courses.length} · ${c.name} · Par ${c.par}`;
    const parSoFar = l.courses.slice(0, l.holeIndex).reduce((s, x) => s + x.par, 0);
    this.refs.players.innerHTML = l.players.map((p) => {
      const done = l.strokes[p.id].slice(0, l.holeIndex).reduce((s, v) => s + v, 0);
      const rel = done - parSoFar;
      const relTxt = l.holeIndex === 0 ? '' : ` (${rel > 0 ? '+' : ''}${rel === 0 ? '±0' : rel})`;
      const cur = p.id === l.current && this.stage === 'play';
      const now = l.strokes[p.id][l.holeIndex] ?? 0;
      const style = cur ? `border-color:${this.colors[p.id]}; box-shadow: 0 0 0 3px ${this.colors[p.id]}` : '';
      const off = this.ctx.isConnected(p.id) ? '' : 'opacity:.45;';
      return `<span class="chip" style="${style};${off}"><span class="dot" style="background:${this.colors[p.id]}"></span>${esc(p.name)} · ${now}${relTxt}</span>`;
    }).join('');
  }

  renderCard() {
    const l = this.logic;
    const holes = l.courses;
    const head = holes.map((_, i) => `<th>${i + 1}</th>`).join('');
    const pars = holes.map((c) => `<td>${c.par}</td>`).join('');
    const rows = l.players.map((p) => {
      const cells = holes.map((c, i) => {
        const v = l.strokes[p.id][i];
        if (v == null) return '<td class="muted">–</td>';
        const cls = v < c.par ? 'under' : v > c.par ? 'over' : '';
        return `<td class="${cls} ${i === l.holeIndex ? 'current' : ''}">${v}</td>`;
      }).join('');
      return `<tr><td><span class="dot" style="display:inline-block;width:18px;height:18px;border-radius:50%;background:${this.colors[p.id]};margin-right:12px"></span>${esc(p.name)}</td>${cells}<td class="total">${l.total(p.id)}</td></tr>`;
    }).join('');
    const isLast = l.holeIndex === l.courses.length - 1;
    this.refs.card.innerHTML = `
      <h2>${isLast ? '🏁 Endstand' : `Zwischenstand nach Bahn ${l.holeIndex + 1}`}</h2>
      <table>
        <tr><th>Bahn</th>${head}<th>Σ</th></tr>
        <tr class="muted"><td>Par</td>${pars}<td>${holes.slice(0, l.holeIndex + 1).reduce((s, c) => s + c.par, 0)}</td></tr>
        ${rows}
      </table>
      <p class="muted" style="font-size:26px">${isLast ? 'Gleich gibt es die Siegerehrung …' : 'Nächste Bahn kommt gleich …'}</p>`;
  }

  banner(text, color = null) {
    const b = document.createElement('div');
    b.className = 'banner';
    b.textContent = text;
    if (color) b.style.color = color;
    this.refs.banners.appendChild(b);
    setTimeout(() => b.remove(), 1900);
  }

  /** Statische Ebene der Bahn (Fläche, Zonen, Wände, Hindernisse) einmal vorzeichnen. */
  renderStatic() {
    const c = this.logic.course;
    const g = this.staticLayer.getContext('2d');
    g.clearRect(0, 0, FIELD.w, FIELD.h);

    for (const d of c.decor ?? []) drawTree(g, d.x, d.y);

    // Spielflächen: normalerweise die erste Bande; bei rooms:true alle geschlossenen (getrennte Räume)
    const areas = c.rooms ? c.walls.filter((w) => w.closed).map((w) => w.points) : [c.walls[0].points ?? c.walls[0]];
    // Rasen
    g.save();
    g.beginPath();
    for (const a of areas) {
      g.moveTo(a[0][0], a[0][1]);
      for (const [x, y] of a.slice(1)) g.lineTo(x, y);
      g.closePath();
    }
    const grad = g.createLinearGradient(0, 0, 0, FIELD.h);
    grad.addColorStop(0, '#1e7a4f');
    grad.addColorStop(1, '#145c3b');
    g.fillStyle = grad;
    g.fill();
    g.clip();
    // Frost-Muster
    const rnd = seeded(this.logic.holeIndex + 7);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 900; i++) g.fillRect(rnd() * FIELD.w, rnd() * FIELD.h, 2, 2);
    // Zonen
    for (const z of c.zones ?? []) drawZone(g, z, rnd);
    g.restore();

    // Abschlag
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath();
    g.arc(c.tee[0], c.tee[1], 26, 0, Math.PI * 2);
    g.fill();

    // Loch
    const [hx, hy] = c.hole;
    g.fillStyle = '#0b0d14';
    g.beginPath();
    g.arc(hx, hy, HOLE_R, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 3;
    g.stroke();

    // Innere Blöcke füllen
    for (const w of c.rooms ? [] : c.walls.slice(1)) {
      if (w.closed) {
        path(g, w.points, true);
        g.fillStyle = '#262a45';
        g.fill();
      }
    }
    // Wände
    g.save();
    g.shadowColor = 'rgba(255, 220, 140, 0.55)';
    g.shadowBlur = 14;
    g.strokeStyle = '#f3e3b5';
    g.lineWidth = 12;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const w of c.walls) {
      const pts = w.points ?? w;
      path(g, pts, w.closed ?? false);
      g.stroke();
    }
    g.restore();

    for (const b of c.bumpers ?? []) drawBumper(g, b);
  }

  draw(t) {
    const g = this.g;
    const l = this.logic;
    const c = l.course;
    g.clearRect(0, 0, FIELD.w, FIELD.h);
    if (!c) return;
    g.drawImage(this.staticLayer, 0, 0);

    // animierte Booster-Pfeile
    for (const z of c.zones ?? []) if (z.type === 'boost') drawBoost(g, z, t);

    // Kamin-Portale (wirbelnde Ringe, Paare in gleicher Farbe)
    for (const [i, p] of (c.portals ?? []).entries()) {
      const hue = PORTAL_COLORS[i % PORTAL_COLORS.length];
      for (const [x, y] of [p.a, p.b]) drawPortal(g, x, y, p.r ?? PORTAL_R, hue, t);
    }

    // Spinner
    for (const s of c.spinners ?? []) {
      const [a, b] = spinnerSegment(s, l.time);
      g.strokeStyle = '#c8955a';
      g.lineWidth = 16;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
      g.fillStyle = '#ffcc33';
      g.beginPath();
      g.arc(s.x, s.y, 9, 0, Math.PI * 2);
      g.fill();
    }

    // Fahne
    const [hx, hy] = c.hole;
    g.strokeStyle = '#ddd';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(hx, hy);
    g.lineTo(hx, hy - 90);
    g.stroke();
    const wave = Math.sin(t * 3) * 6;
    g.fillStyle = '#ff5fa2';
    g.beginPath();
    g.moveTo(hx, hy - 90);
    g.quadraticCurveTo(hx + 30, hy - 82 + wave, hx + 58, hy - 74);
    g.lineTo(hx, hy - 58);
    g.fill();

    // Bälle (aktueller zuletzt, damit er oben liegt)
    const order = l.players.map((p) => p.id).sort((a) => (a === l.current ? 1 : -1));
    for (const id of order) {
      const b = l.balls?.[id];
      if (!b || b.sunk) continue;
      const cur = id === l.current && this.stage === 'play';
      if (cur && !b.moving) {
        const pulse = (t * 1.5) % 1;
        g.strokeStyle = this.colors[id];
        g.globalAlpha = 1 - pulse;
        g.lineWidth = 4;
        g.beginPath();
        g.arc(b.x, b.y, BALL_R + 6 + pulse * 26, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      }
      g.globalAlpha = cur || this.stage !== 'play' ? 1 : 0.55;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath();
      g.arc(b.x + 3, b.y + 4, BALL_R, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = this.colors[id];
      g.beginPath();
      g.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#fff';
      g.lineWidth = 2.5;
      g.stroke();
      g.globalAlpha = 1;
      if (cur) {
        g.font = 'bold 26px Segoe UI, Roboto, sans-serif';
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        g.shadowColor = 'rgba(0,0,0,0.8)';
        g.shadowBlur = 6;
        g.fillText(this.names[id], b.x, b.y - 26);
        g.shadowBlur = 0;
      }
    }

    // Zielhilfe
    const cb = l.currentBall;
    if (this.aim && cb && !cb.moving && this.stage === 'play') {
      const { angle, power } = this.aim;
      const len = 40 + power * 280;
      const ex = cb.x + Math.cos(angle) * len;
      const ey = cb.y + Math.sin(angle) * len;
      g.strokeStyle = this.colors[l.current];
      g.lineWidth = 6;
      g.setLineDash([14, 12]);
      g.lineDashOffset = -t * 40;
      g.beginPath();
      g.moveTo(cb.x, cb.y);
      g.lineTo(ex, ey);
      g.stroke();
      g.setLineDash([]);
      // Pfeilspitze
      g.fillStyle = this.colors[l.current];
      g.beginPath();
      g.moveTo(ex + Math.cos(angle) * 18, ey + Math.sin(angle) * 18);
      g.lineTo(ex + Math.cos(angle + 2.5) * 16, ey + Math.sin(angle + 2.5) * 16);
      g.lineTo(ex + Math.cos(angle - 2.5) * 16, ey + Math.sin(angle - 2.5) * 16);
      g.fill();
      g.font = 'bold 24px Segoe UI, Roboto, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.fillText(`${Math.round(power * 100)} %`, ex + Math.cos(angle) * 46, ey + Math.sin(angle) * 46 + 8);
    }
  }
}

function sunkLabel(strokes, par) {
  if (strokes === 1) return 'ASS! 🎯';
  const d = strokes - par;
  if (d <= -2) return 'Eagle! 🦅';
  if (d === -1) return 'Birdie! 🐦';
  if (d === 0) return 'Par ✓';
  if (d === 1) return 'Bogey';
  return `Eingelocht (+${d})`;
}

function path(g, pts, closed) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}

function seeded(seed) {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function bounds(poly) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function drawZone(g, z, rnd) {
  path(g, z.poly, true);
  const b = bounds(z.poly);
  if (z.type === 'ice') {
    g.fillStyle = 'rgba(200, 236, 255, 0.55)';
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const x = b.x0 + rnd() * (b.x1 - b.x0);
      const y = b.y0 + rnd() * (b.y1 - b.y0);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 30 + rnd() * 50, y - 10 - rnd() * 20);
      g.stroke();
    }
    g.restore();
  } else if (z.type === 'snow') {
    g.fillStyle = 'rgba(244, 248, 255, 0.88)';
    g.fill();
    g.fillStyle = 'rgba(170, 190, 220, 0.5)';
    for (let i = 0; i < 60; i++) {
      const x = b.x0 + rnd() * (b.x1 - b.x0);
      const y = b.y0 + rnd() * (b.y1 - b.y0);
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  } else if (z.type === 'water') {
    g.fillStyle = '#0f3d73';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = 'rgba(140, 200, 255, 0.5)';
    g.lineWidth = 2;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    for (let r = 12; r < Math.min(b.x1 - b.x0, b.y1 - b.y0) / 2; r += 14) {
      g.beginPath();
      g.arc(cx, cy, r, 0.3, 2.6);
      g.stroke();
    }
  } else if (z.type === 'boost') {
    g.fillStyle = 'rgba(255, 204, 51, 0.16)';
    g.fill();
  }
}

function drawBoost(g, z, t) {
  const b = bounds(z.poly);
  const [dx, dy] = z.dir;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const span = Math.abs(dx) > Math.abs(dy) ? b.x1 - b.x0 : b.y1 - b.y0;
  const ang = Math.atan2(dy, dx);
  g.save();
  path(g, z.poly, true);
  g.clip();
  g.translate(cx, cy);
  g.rotate(ang);
  g.strokeStyle = 'rgba(255, 204, 51, 0.8)';
  g.lineWidth = 8;
  g.lineCap = 'round';
  const offset = (t * 80) % 60;
  for (let x = -span / 2 - 60 + offset; x < span / 2 + 30; x += 60) {
    g.beginPath();
    g.moveTo(x - 18, -26);
    g.lineTo(x + 6, 0);
    g.lineTo(x - 18, 26);
    g.stroke();
  }
  g.restore();
}

const PORTAL_COLORS = ['#b46bff', '#38d9ff'];

function drawPortal(g, x, y, r, color, t) {
  g.save();
  g.translate(x, y);
  const glow = g.createRadialGradient(0, 0, 2, 0, 0, r * 1.15);
  glow.addColorStop(0, '#0a0f26');
  glow.addColorStop(0.55, color);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, r * 1.15, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a = t * 4 + (k * Math.PI * 2) / 3;
    g.beginPath();
    g.arc(0, 0, r * 0.75, a, a + 1.1);
    g.stroke();
  }
  g.restore();
}

function drawBumper(g, b) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.5)';
  g.shadowBlur = 12;
  if (b.look === 'bottle') {
    g.fillStyle = '#1f6f3a';
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = '#e9d8a6';
    g.beginPath();
    g.arc(b.x, b.y, b.r * 0.55, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffcc33';
    g.beginPath();
    g.arc(b.x, b.y, b.r * 0.28, 0, Math.PI * 2);
    g.fill();
  } else if (b.look === 'star') {
    g.fillStyle = '#ffcc33';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? b.r * 0.5 : b.r * 1.05;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      g.lineTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  } else if (b.look === 'clock') {
    g.fillStyle = '#f6f1e4';
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = '#1c1146';
    g.lineWidth = 4;
    g.stroke();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(b.x, b.y);
    g.lineTo(b.x, b.y - b.r * 0.75);
    g.moveTo(b.x, b.y);
    g.lineTo(b.x - b.r * 0.08, b.y - b.r * 0.5);
    g.stroke();
  } else {
    g.fillStyle = '#ff5fa2';
    g.beginPath();
    g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawTree(g, x, y) {
  g.fillStyle = '#0f3b2a';
  for (let i = 0; i < 3; i++) {
    const w = 70 - i * 16;
    const top = y - 40 - i * 34;
    g.beginPath();
    g.moveTo(x, top - 40);
    g.lineTo(x + w / 2, top + 20);
    g.lineTo(x - w / 2, top + 20);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.arc(x, y - 148, 6, 0, Math.PI * 2);
  g.fill();
}
