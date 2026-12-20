// Neujahrs-Minigolf – TV-Seite (Darstellung, Ablauf, Handy-Steuerung).
import { seasonInfo } from '../kit/season.js';
import { GolfGame } from './logic.js';
import { COURSES, WORLDS, HOLE_COUNTS, pickHoles } from './courses.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { topOf } from '../../core/highlights.js';
import { zoneAt, FIELD, BALL_R, HOLE_R, PORTAL_R } from './physics.js';
import { winterSky, paintCourse, drawLights, drawBoost, drawBelt, drawWind, drawMover, drawPortal, drawSpinner, drawRipples, drawBall, drawTrail, drawFlag, drawSnow, PORTAL_COLORS } from './render.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';
import { perf, sizeCanvas } from '../../tv/perf.js';

const INTRO_MS = 2200;
const CARD_MS = 6000;
const TURN_MS = 60_000;
const UNLOCK_GRACE_MS = 15_000; // so lange wartet ein Zug auf ein gesperrtes Handy, bevor übersprungen wird
const LAST_WAIT_MS = 60_000; // sind alle anderen fertig, wird so lange gewartet (Überspringen hieße: Bahn vorbei)

export default {
  id: 'golf',
  title: 'Neujahrs-Minigolf',
  icon: '⛳',
  mood: 'groove', // Musik: dezenter Groove
  blurb: 'Zurückziehen, zielen, loslassen – wer braucht die wenigsten Schläge?',
  rules: ["Wer dran ist, zieht am Handy in die Richtung, in die der Ball soll – loslassen schlägt.", "Je weiter du ziehst, desto fester. Eis rutscht, Schnee bremst, Kamine beamen, Bänder und Wind schieben.", "Wer die wenigsten Schläge braucht, gewinnt."],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    {
      key: 'holes',
      label: 'Bahnen',
      choices: [{ value: 3, label: '3 (kurz)' }, { value: 6, label: '6' }, { value: 9, label: '9' }, { value: 12, label: '12' }, { value: 18, label: '18 (lang)' }],
      default: 6,
    },
    {
      key: 'level',
      label: 'Schwierigkeit',
      choices: [{ value: 'mixed', label: 'Gemischt' }, { value: 'easy', label: 'Leicht' }, { value: 'hard', label: 'Knifflig' }],
      default: 'mixed',
    },
  ],
  create: (ctx) => new GolfTv(ctx),
};

class GolfTv {
  constructor(ctx) {
    this.ctx = ctx;
    this.season = seasonInfo(ctx).season;
    const n = HOLE_COUNTS.includes(ctx.options.holes) ? ctx.options.holes : 6;
    const name = (i) => COURSES[i].name;
    const set = pickHoles(n, Math.random, (group, need) => {
      const fresh = freshPool('golf', group.map(name), (x) => x, need);
      return group.filter((i) => fresh.includes(name(i)));
    }, ctx.options.level);
    markUsed('golf', set.map(name));
    this.logic = new GolfGame({ players: ctx.players, courses: set.map((i) => COURSES[i]) });
    this.colors = Object.fromEntries(ctx.players.map((p) => [p.id, p.color]));
    this.names = Object.fromEntries(ctx.players.map((p) => [p.id, p.name]));
    this.byId = Object.fromEntries(ctx.players.map((p) => [p.id, p]));
    this.aim = null;
    this.turnSeq = 0;
    this.stage = 'intro'; // intro | play | card
    this.trails = {};
    this.fx = [];
  }

  hasPlayer(id) {
    return id in this.logic.strokes;
  }

  /** Bahnname – außerhalb der Silvesterzeit ohne Mitternacht (course.neutral). */
  courseName(c) {
    return (!this.season && c.neutral) || c.name;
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
    if (this.waitingFor) return this.giveUpWaiting(true);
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
      // score: Gesamtschläge (weniger ist besser) – für Rekorde in der Ruhmeshalle
      const ranking = this.logic.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} Schläge`, score: r.score }));
      return this.ctx.finish(ranking, this.highlights());
    }
    this.renderStatic();
    this.stage = 'intro';
    const c = this.logic.course;
    this.banner(`Bahn ${this.logic.holeIndex + 1} · ${worldName(c) ? `${worldName(c)} · ` : ''}Par ${c.par}`);
    this.renderHead();
    this.syncEveryone();
    this.later(INTRO_MS, () => this.beginPlay());
  }

  beginPlay() {
    this.cancelStage?.(); // Intro übersprungen → dessen Timer darf nicht noch einmal beginPlay() auslösen
    this.cancelStage = null;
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
    this.waitSince = this.ctx.now();
    this.showWait(`📱 ${this.names[id]}, du bist dran – Handy entsperren!`);
    this.cancelGrace = this.ctx.after(UNLOCK_GRACE_MS, () => this.giveUpWaiting());
  }

  /** @param {boolean} [force] Spielleitung hat übersprungen → nicht weiter warten */
  giveUpWaiting(force = false) {
    const id = this.waitingFor;
    if (!id) return this.stopWaiting();
    const last = this.logic.isLastOpen(id);
    const waited = this.ctx.now() - (this.waitSince ?? 0);
    if (last && !force && waited < LAST_WAIT_MS) {
      // Alle anderen sind fertig: Überspringen hieße Bahnende mit Maximum → weiter warten (begrenzt)
      this.cancelGrace = this.ctx.after(Math.min(UNLOCK_GRACE_MS, LAST_WAIT_MS - waited), () => this.giveUpWaiting());
      return;
    }
    this.stopWaiting();
    this.ctx.toast(last
      ? `${esc(this.names[id])} ist nicht zurückgekommen – Bahn endet mit dem Maximum`
      : `${esc(this.names[id])} wird übersprungen, bis das Handy wieder da ist`);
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
      if (e === 'bump' || e === 'mover') this.ctx.sound.bump();
      if (e === 'kick') this.ctx.sound.boing();
      if (e === 'portal') this.ctx.sound.whistle();
      if (e === 'stopped' && l.balls?.[this.sunkPlayer]?.moved) {
        l.balls[this.sunkPlayer].moved = false;
        this.ctx.toast('Ball lag im Weg – an die nächste freie Stelle gelegt');
      }
      if (e === 'water') {
        this.ctx.sound.splash();
        const tr = this.trails?.[this.sunkPlayer];
        const at = tr?.[tr.length - 1];
        if (at) this.ripple(at[0], at[1], 'rgba(170, 220, 255, 0.9)');
        this.banner('Platsch! 💦 +1');
      }
      if (e === 'sunk') {
        this.zoomAt = this.clock;
        this.ctx.sound.sunk();
        const id = this.sunkPlayer;
        this.ripple(l.course.hole[0], l.course.hole[1], '#ffd34d');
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
    // vor dem Bahnende melden – sonst käme der Hinweis erst auf der nächsten Bahn (mit deren Maximum)
    if (l.lastPickup) {
      this.ctx.toast(`${esc(this.names[l.lastPickup])} hebt den Ball auf (max. ${l.maxStrokes} Schläge)`);
      l.lastPickup = null;
    }
    if (l.phase === 'holeDone') return this.showCard();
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
    if (this.stage === 'intro') text = `Bahn ${base.hole}: ${this.courseName(l.course)}${worldName(l.course) ? ` · ${worldName(l.course)}` : ''}`;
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
    this.refs.hole.textContent = `Bahn ${l.holeIndex + 1}/${l.courses.length} · ${this.courseName(c)} · Par ${c.par}`;
    const parSoFar = l.courses.slice(0, l.holeIndex).reduce((s, x) => s + x.par, 0);
    this.refs.players.innerHTML = l.players.map((p) => {
      const done = l.strokes[p.id].slice(0, l.holeIndex).reduce((s, v) => s + v, 0);
      const rel = done - parSoFar;
      const relTxt = l.holeIndex === 0 ? '' : ` (${rel > 0 ? '+' : ''}${rel === 0 ? '±0' : rel})`;
      const cur = p.id === l.current && this.stage === 'play';
      const now = l.strokes[p.id][l.holeIndex] ?? 0;
      const style = cur ? `border-color:${this.colors[p.id]}; box-shadow: 0 0 0 3px ${this.colors[p.id]}` : '';
      const off = this.ctx.isConnected(p.id) ? '' : 'opacity:.45;';
      return `<span class="chip" style="${style};${off}">${avatarHtml(this.byId[p.id], 34, { turn: cur })}${esc(p.name)} · ${now}${relTxt}</span>`;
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

  /** Statische Ebene der Bahn (Umgebung, Rasen, Zonen, Banden, Hindernisse) einmal vorzeichnen. */
  renderStatic() {
    this.zoomAt = null;
    this.paintStatic();
    this.trails = {};
    this.fx = [];
  }

  /** Statische Ebene in der aktuellen internen Auflösung (Grafik-Stufe/Anzeige, web/tv/perf.js) malen. */
  paintStatic() {
    this.staticK = perf.resolution();
    const g = sizeCanvas(this.staticLayer, FIELD.w, FIELD.h, this.staticK);
    this.deco = paintCourse(g, this.logic.course, this.logic.holeIndex + 1);
  }

  /** Kurzer Ring-Effekt (Einlochen, Platsch) an einer Stelle. */
  ripple(x, y, color) {
    this.fx = (this.fx ?? []).filter((f) => this.clock - f.t0 < 1);
    this.fx.push({ x, y, t0: this.clock ?? 0, color });
  }

  draw(t) {
    this.clock = t;
    const l = this.logic;
    const c = l.course;
    const k = perf.resolution();
    const g = sizeCanvas(this.canvas, FIELD.w, FIELD.h, k, this.g);
    g.clearRect(0, 0, FIELD.w, FIELD.h);
    if (!c) return;
    if (k !== this.staticK) this.paintStatic(); // Grafik-Stufe gewechselt → Kulisse passend neu malen
    g.save();
    const eco = document.body.classList.contains('eco');
    const age = t-this.zoomAt;
    if (!eco && this.zoomAt != null && age >= 0 && age < .9) {
      const zoom = 1+.17*Math.sin(Math.PI*age/.9);
      g.translate(...c.hole);
      g.scale(zoom,zoom);
      g.translate(-c.hole[0],-c.hole[1]);
    }
    g.drawImage(this.staticLayer, 0, 0, FIELD.w, FIELD.h);
    if (!eco) winterSky(g, this.deco, t);
    drawLights(g, this.deco, t);

    for (const z of c.zones ?? []) {
      if (z.type === 'boost' && z.look !== 'slope') drawBoost(g, z, t);
      else if (z.type === 'belt') drawBelt(g, z, l.time);
      else if (z.type === 'wind') drawWind(g, z, l.time);
    }
    for (const [i, p] of (c.portals ?? []).entries()) {
      const hue = PORTAL_COLORS[i % PORTAL_COLORS.length];
      for (const [x, y] of [p.a, p.b]) drawPortal(g, x, y, p.r ?? PORTAL_R, hue, t);
    }
    for (const s of c.spinners ?? []) drawSpinner(g, s, l.time);
    for (const m of c.movers ?? []) drawMover(g, m, l.time);
    drawRipples(g, this.fx ?? [], t);

    // Bälle (aktueller zuletzt, damit er oben liegt)
    const order = l.players.map((p) => p.id).sort((a) => (a === l.current ? 1 : -1));
    for (const id of order) {
      const b = l.balls?.[id];
      const trail = (this.trails[id] ??= []);
      if (!b || b.sunk) {
        trail.length = 0;
        continue;
      }
      if (b.moving) {
        const last = trail[trail.length - 1];
        // Sprung (Portal, Wasser zurück) → Spur neu beginnen
        if (last && Math.hypot(last[0] - b.x, last[1] - b.y) > 60) trail.length = 0;
        trail.push([b.x, b.y]);
        if (trail.length > 16) trail.shift();
      } else if (trail.length) trail.splice(0, 2);
      drawTrail(g, trail, this.colors[id]);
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
      // nahe am Loch rollt der Ball „über die Kante“ – kleiner zeichnen
      const dh = Math.hypot(b.x - c.hole[0], b.y - c.hole[1]);
      const scale = dh < HOLE_R ? 0.8 + 0.2 * (dh / HOLE_R) : 1;
      if (!eco && b.moving && zoneAt(c,b.x,b.y)?.type==='snow') {
        g.fillStyle='#ffffffaa';
        for (let j=0;j<9;j++) {
          const a=t*12+j*4;
          g.beginPath();g.arc(b.x+Math.cos(a)*18,b.y+Math.sin(a)*14,2+j%3,0,Math.PI*2);g.fill();
        }
      }
      drawBall(g, b.x, b.y, this.colors[id], cur || this.stage !== 'play' ? 1 : 0.6, scale);
      if (cur) {
        g.font = 'bold 26px Segoe UI, Roboto, sans-serif';
        g.textAlign = 'center';
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(0,0,0,0.65)';
        g.lineJoin = 'round';
        g.strokeText(this.names[id], b.x, b.y - 26);
        g.fillStyle = '#fff';
        g.fillText(this.names[id], b.x, b.y - 26);
      }
    }

    drawFlag(g, c.hole, t, l.holeIndex + 1);

    // Zielhilfe
    const cb = l.currentBall;
    if (this.aim && cb && !cb.moving && this.stage === 'play') {
      const { angle, power } = this.aim;
      const len = 40 + power * 280;
      const ex = cb.x + Math.cos(angle) * len;
      const ey = cb.y + Math.sin(angle) * len;
      const col = this.colors[l.current];
      // Punkte werden in Schlagrichtung größer und laufen nach vorn
      const step = 22;
      const off = (t * 50) % step;
      g.fillStyle = col;
      for (let d = 18 + off; d < len; d += step) {
        const f = d / len;
        g.globalAlpha = 0.35 + f * 0.65;
        g.beginPath();
        g.arc(cb.x + Math.cos(angle) * d, cb.y + Math.sin(angle) * d, 3 + f * 3.5, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      // Pfeilspitze mit Kontur
      g.beginPath();
      g.moveTo(ex + Math.cos(angle) * 20, ey + Math.sin(angle) * 20);
      g.lineTo(ex + Math.cos(angle + 2.5) * 17, ey + Math.sin(angle + 2.5) * 17);
      g.lineTo(ex + Math.cos(angle - 2.5) * 17, ey + Math.sin(angle - 2.5) * 17);
      g.closePath();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.stroke();
      g.fill();
      // Stärke-Anzeige
      const px = ex + Math.cos(angle) * 50;
      const py = ey + Math.sin(angle) * 50;
      g.font = 'bold 24px Segoe UI, Roboto, sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 5;
      g.strokeStyle = 'rgba(0,0,0,0.65)';
      g.strokeText(`${Math.round(power * 100)} %`, px, py + 8);
      g.fillStyle = power > 0.85 ? '#ff8f6b' : '#fff';
      g.fillText(`${Math.round(power * 100)} %`, px, py + 8);
    }

    g.restore();
    if (!eco && !this.deco?.indoor) drawSnow(g, t);
  }
}

function worldName(c) {
  return WORLDS[c?.world] ?? '';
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
