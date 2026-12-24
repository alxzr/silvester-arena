// Minigolf (in der Silvesterzeit „Neujahrs-Minigolf“) – TV-Seite (Darstellung, Ablauf, Handy-Steuerung).
import { stageHeadHtml, StageHead } from '../../tv/stage.js';
import { icon } from '../../shared/icons.js';
import { seasonInfo } from '../kit/season.js';
import { isSilvesterSeason } from '../../tv/midnight.js';
import { GolfGame, EXTRA_STROKES } from './logic.js';
import { SOLO_RECORD } from '../kit/howto.js';
import { COURSES, HOLE_COUNTS, pickHoles, worldName, courseName } from './courses.js';
import { freshPool, markUsed } from '../../core/used-store.js';
import { topOf } from '../../core/highlights.js';
import { zoneAt, PORTAL_R } from './physics.js';
import {
  fitView, paintBackdrop, paintCourse, drawBelt, drawWind, drawMover, drawPortal, drawSpinner, drawRipples,
  drawBall, drawTrail, drawFlag, drawSnow, drawAim, drawTag, makeTag, makeNameTag, makeConfetti, drawConfetti,
  drawSinking, placePowerPlate, firstWallDistance, tagLayout, aimLength,
  PORTAL_COLORS, BALL_SCREEN_R, SINK_S, AIM_DOTS,
} from './render.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml, avatarThumb, isDrawn, warmAvatars } from '../../tv/avatar.js';
import { perf, sizeCanvas } from '../../tv/perf.js';
import { allowed as allowed3d, noteLoss, openSurface } from './3d/support.js';

const INTRO_MS = 2200; // zählt erst, wenn die Bahn zu sehen ist
const LOAD_MAX_S = 6; // so lange wartet die Bahn-Ansage auf die 3D-Bühne, dann geht es auf dieser Bahn in 2D los
const PREPARE_AFTER_MS = 900; // erst steht die Zählkarte, dann wird dahinter die nächste Bahn vorbereitet
const CARD_MS = 6000;
const TURN_MS = 60_000; // allein
const TURN_MS_GROUP = 40_000; // ab zwei Spielern (wer nicht dran ist, zielt am Handy schon vor)
const UNLOCK_GRACE_MS = 15_000; // so lange wartet ein Zug auf ein gesperrtes Handy, bevor übersprungen wird
const LAST_WAIT_MS = 60_000; // sind alle anderen fertig, wird so lange gewartet (Überspringen hieße: Bahn vorbei)
const STAGE_W = 1920;
const STAGE_H = 992; // Bühne unter der 88-px-Kopfleiste (Fallback, gemessen wird die echte Größe)

/** Physik-Ereignis → Klang; HARD_HIT: Aufpralltempo, ab dem es am lautesten klingt. */
const KNOCKS = { wall: 'wall', bump: 'bump', mover: 'bump', kick: 'boing', rim: 'rim', ball: 'klack' };
const HARD_HIT = 1100;
/** Ab dieser Härte ist ein Stoß gegen einen anderen Ball einen Spruch wert. */
const SHOVE_HIT = 200;
/** Untergrund → Rollgeräusch (ROLL in web/tv/sound.js), sonst Rasen. */
const ROLL_ON = { ice: 'eis', snow: 'schnee', belt: 'holz' };

/** three.js und die 3D-Bühne kommen erst, wenn ein Gerät sie zeigen kann (und nie aufs Handy). */
const load3d = () => import('./3d/view.js');

const season = () => isSilvesterSeason(Date.now());
/** Sparmodus oder reduzierte Bewegung: Endzustand ohne Zusatzanimation (kein Einsinken, kein Zoom). */
const calm = () => !!globalThis.document?.body?.classList.contains('eco') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default {
  id: 'golf',
  get title() { return season() ? 'Neujahrs-Minigolf' : 'Minigolf'; },
  mood: 'groove', // Musik: dezenter Groove
  blurb: 'Zielen, ziehen, loslassen – wer braucht die wenigsten Schläge?',
  howto: (n) => ({
    goal: n === 1 ? 'Loch auf jeder Bahn mit möglichst wenigen Schlägen ein.' : 'Wer insgesamt die wenigsten Schläge braucht, gewinnt.',
    play: [
      'Am Handy in die Richtung ziehen, in die der Ball soll – je weiter, desto fester. Loslassen schlägt.',
      season() ? 'Eis rutscht, Schnee bremst, Kamine beamen, Bänder und Wind schieben.' : 'Fliesen rutschen, Sand bremst, Röhren beamen, Bänder und Wind schieben.',
      n !== 1 && 'Ihr schlagt reihum, jeder einmal. Wer wartet, kann schon vorzielen.',
    ],
    points: ['Jeder Schlag zählt – weniger ist besser. Ball im Wasser: +1 Strafschlag.'],
    special: [
      n !== 1 && 'Bälle stoßen sich weg. Gestoßen werden kostet nichts – und fällt dein Ball dabei rein, ist er drin.',
      `Höchstens Par + ${EXTRA_STROKES} Schläge pro Bahn, dann wird der Ball aufgehoben.`,
      `Nach ${(n === 1 ? TURN_MS : TURN_MS_GROUP) / 1000} Sekunden ohne Schlag verfällt der Zug: +1 Schlag.`,
      n === 1 && SOLO_RECORD,
    ],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'skill', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 'holes', round: 6, player: 35 }, // grobe Dauer: je Bahn: Bahnkarte 6 s + je Person ca. 35 s (2–3 Schläge, Zug bis 40 s)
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

/** „+2“, „±0“, „−1“ (Stand zu Par). */
export function relLabel(rel) {
  return rel > 0 ? `+${rel}` : rel < 0 ? `−${-rel}` : '±0';
}

/** Kurzwort für das Ergebnis einer Bahn. */
export function sunkLabel(strokes, par) {
  if (strokes === 1) return 'Hole-in-one!';
  const d = strokes - par;
  if (d <= -2) return 'Eagle!';
  if (d === -1) return 'Birdie!';
  if (d === 0) return 'Par';
  if (d === 1) return 'Bogey';
  return `+${d}`;
}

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
    this.turnMs = ctx.players.length > 1 ? TURN_MS_GROUP : TURN_MS;
    this.turnSeq = 0;
    this.match = Math.floor(Math.random() * 36 ** 6).toString(36); // trennt vorbereitete Schläge verschiedener Partien
    this.stage = 'intro'; // intro | play | card
    this.trails = {};
    this.sinking = {}; // id → Bilduhr beim Einlochen
    this.pushedBy = {}; // id → wer den Ball seit dem letzten eigenen Schlag weggestoßen hat (fürs Handy)
    this.gifts = {}; // id → wer den Ball auf dieser Bahn eingelocht hat
    this.newShot();
    this.stamps = [];
    this.fx = [];
    this.confetti = [];
    this.images = {};
    this.shown = null; // womit diese Bahn gezeigt wird: '2d' | '3d' | null (noch nicht zu sehen)
    this.open3d(); // schon jetzt: Während der Regelkarte ist Zeit, three.js und die erste Bahn vorzubereiten
    this.stopWarmup = ctx.loop(() => this.view3d && this.guard3d(() => this.view3d.prepare(this.logic.courses[0], 1, STAGE_W, STAGE_H)));
  }

  /** Die 3D-Bühne, falls sie diese Bahn zeigt. */
  get d3() {
    return this.shown === '3d' ? this.view3d : null;
  }

  get title() {
    return this.season ? 'Neujahrs-Minigolf' : 'Minigolf';
  }

  hasPlayer(id) {
    return id in this.logic.strokes;
  }

  /** Bahnname – außerhalb der Silvesterzeit ohne Mitternacht/Schnee/Feuerwerk (course.neutral). */
  courseName(c) {
    return courseName(c, this.season);
  }

  worldName(c) {
    return worldName(c, this.season);
  }

  start() {
    this.stopWarmup?.();
    this.buildDom();
    this.loadAvatars();
    this.ctx.loop((dt, now) => {
      this.update(dt);
      this.rollSound();
      this.draw(now / 1000);
    });
    this.nextHole();
  }

  destroy() {
    this.resizeObs?.disconnect();
    this.gone = true; // eine noch ladende 3D-Bühne wird gleich wieder verworfen
    this.stopWarmup?.();
    this.ctx.sound.roll?.();
    this.close3d();
  }

  /** Zwischenbildschirm-Timer (Bahn-Intro, Scorekarte) über die pausierbare Spieluhr. */
  later(ms, fn) {
    this.cancelStage?.();
    this.cancelStage = this.ctx.after(ms, fn);
  }

  /** Spielleitung: Intro/Karte überspringen bzw. Zug des aktuellen Spielers (+1 Schlag). */
  onSkip() {
    if (this.stage === 'intro') return this.introWaits ? void (this.introSkipped = true) : this.beginPlay();
    if (this.stage === 'card') return this.nextHole();
    if (this.waitingFor) return this.giveUpWaiting(true);
    if (this.logic.phase === 'aim') this.timeoutTurn('wurde übersprungen');
  }

  timeoutTurn(why = 'war zu langsam') {
    const l = this.logic;
    const id = l.current;
    if (this.stage !== 'play' || l.phase !== 'aim' || !id) return;
    if (l.skipTurn(id)) {
      this.note(`${this.names[id]} ${why} – +1 Schlag`);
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
    const out = topOf(aces).map((id) => ({ id, icon: 'flag', title: 'Hole-in-one!', text: `${name(id)} lochte mit dem ersten Schlag ein${aces[id] > 1 ? ` – ${aces[id]}×` : ''}` }));
    if (!out.length) out.push(...topOf(birdies).map((id) => ({ id, icon: 'star', title: 'Birdie-König', text: `${name(id)}: ${birdies[id]}× unter Par` })));
    return out;
  }

  // ---- Ablauf ----
  nextHole() {
    this.refs.card.hidden = true;
    this.cancelStage?.(); // Zählkarte übersprungen: ihr Timer darf nicht noch eine Bahn weiterschalten
    this.cancelStage = null;
    if (!this.logic.nextHole()) {
      // score: Gesamtschläge (weniger ist besser) – für Rekorde in der Ruhmeshalle
      const ranking = this.logic.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} Schläge`, score: r.score }));
      return this.ctx.finish(ranking, this.highlights());
    }
    this.shown = null;
    this.pushedBy = {};
    this.gifts = {};
    this.introSkipped = false;
    this.renderStatic();
    this.stage = 'intro';
    this.introBanner();
    this.renderHead();
    this.syncEveryone();
    // Mit 3D bleibt die Ansage stehen, bis die Bahn wirklich zu sehen ist – vorher läuft keine Uhr
    this.introWaits = !!(this.view3d || this.loading3d);
    this.waitsSince = this.ctx.now() / 1000;
    if (!this.introWaits) this.startIntro();
  }

  /** Die Bahn ist zu sehen: Ansage zu Ende zeigen, dann beginnt der erste Zug. */
  startIntro() {
    this.introWaits = false;
    if (this.introSkipped) return this.beginPlay();
    this.closeIntro?.();
    this.later(INTRO_MS, () => this.beginPlay());
  }

  beginPlay() {
    this.cancelStage?.(); // Intro übersprungen → dessen Timer darf nicht noch einmal beginPlay() auslösen
    this.cancelStage = null;
    this.stage = 'play';
    this.rolling = false; // vom letzten Schlag der vorigen Bahn übrig → sonst doppelter Zugwechsel
    this.lastCurrent = null;
    this.clearBanners?.();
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
    this.waitLimit = UNLOCK_GRACE_MS;
    if (this.ctx.isAway?.(id)) return this.giveUpWaiting(true); // setzt bewusst aus → nicht warten, Zug überspringen (+1 Schlag)
    this.showWait(`${this.names[id]}, du bist dran – Handy entsperren!`);
    this.cancelGrace = this.ctx.after(UNLOCK_GRACE_MS, () => this.giveUpWaiting());
  }

  /** @param {boolean} [force] Spielleitung hat übersprungen → nicht weiter warten */
  giveUpWaiting(force = false) {
    const id = this.waitingFor;
    if (!id) return this.stopWaiting();
    const last = this.logic.isLastOpen(id);
    const waited = this.ctx.now() - (this.waitSince ?? 0);
    if (last && !force && waited < LAST_WAIT_MS) {
      // Alle anderen sind fertig: Überspringen hieße Bahnende mit Maximum → weiter warten (begrenzt);
      // die Zeit-Kapsel zählt dann bis LAST_WAIT_MS weiter statt auf 0 stehen zu bleiben
      this.waitLimit = LAST_WAIT_MS;
      this.cancelGrace = this.ctx.after(Math.min(UNLOCK_GRACE_MS, LAST_WAIT_MS - waited), () => this.giveUpWaiting());
      return;
    }
    this.stopWaiting();
    const away = !!this.ctx.isAway?.(id);
    // Aussetzen am Zug kostet wie ein Zeitablauf einen Schlag – sonst wäre „aussetzen, gleich zurück“ ein Gratis-Überspringen
    if (away && !last && this.logic.current === id) this.logic.skipTurn(id);
    this.ctx.toast(away
      ? `${esc(this.names[id])} setzt aus – ${last ? 'Bahn endet mit dem Maximum' : 'Zug übersprungen, +1 Schlag'}`
      : last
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
      this.waitEl.className = 'golf-wait paper ink';
      this.refs.scene.appendChild(this.waitEl);
    }
    this.waitEl.hidden = !text;
    if (text) this.waitEl.innerHTML = `${icon('phone')}<span>${esc(text)}</span>`;
  }

  update(dt) {
    const l = this.logic;
    const events = l.update(dt);
    for (const { type: e, id, hit, ...more } of events) {
      const ball = l.balls?.[id];
      const own = id === this.shooter;
      this.d3?.event(e, id, ball, this.clock ?? 0);
      // Lochkante: Fällt der Ball gleich hinein, klingt nur das Einlochen
      if (e in KNOCKS && !(e === 'rim' && events.some((o) => o.type === 'sunk' && o.id === id))) this.knock(e, hit);
      if (e === 'ball') this.shove(id, more.other, hit, more.x, more.y);
      if (e === 'portal') this.ctx.sound.whistle();
      if (e === 'stopped' && ball?.moved) {
        ball.moved = false;
        this.note('Ball lag im Weg – an die nächste freie Stelle gelegt');
      }
      if (e === 'water') {
        this.ctx.sound.splash();
        const at = ball?.splashAt;
        if (at) this.ripple(at[0], at[1], '#DDEBFA');
        if (own) this.stamp('Platsch!', '+1 Schlag', 'water', at);
        else {
          delete this.pushedBy[id]; // liegt gleich wieder, wo er war
          if (this.sayOnce()) this.stamp('Platsch!', `${this.names[id]} · ohne Strafschlag`, 'water', at);
        }
      }
      if (e === 'sunk') {
        this.zoomPending = true;
        this.ctx.sound.sunk();
        // erst jetzt (Treffer bestätigt) sinkt der Ball hinter den vorderen Lochrand
        this.sinking[id] = this.clock ?? 0;
        const [hx, hy] = l.course.hole;
        this.ripple(hx, hy, '#FFF4DC');
        this.burst(hx, hy, this.colors[id]);
        const strokes = l.strokes[id][l.holeIndex];
        const label = sunkLabel(strokes, l.course.par);
        const ace = strokes === 1;
        const thanks = !own && this.sayOnce(); // Geschenk: Der Schubs hat den Ball eingelocht
        if (thanks) this.stamp(`Danke, ${this.names[this.shooter]}!`, `${this.names[id]} · ${label}`, 'good', l.course.hole);
        else this.stamp(ace ? 'Hole-in-one!' : 'Eingelocht!', ace ? this.names[id] : `${this.names[id]} · ${label}`, ace ? 'ace' : strokes < l.course.par ? 'good' : 'neutral', l.course.hole);
        this.renderHead();
        if (!own || strokes <= l.course.par) this.head.cheer(id);
        if (!own) {
          this.gifts[id] = this.names[this.shooter];
          this.syncPlayer(id);
        }
      }
    }
    if (this.stage === 'play') {
      if (l.phase === 'holeDone') return this.showCard();
      // Ball liegt still (oder Spieler gewechselt) → nächster Zug
      if (l.phase === 'aim' && (this.rolling || l.current !== this.lastCurrent)) {
        this.rolling = false;
        this.shoveNote();
        this.onTurnChange();
      }
    }
  }

  // ---- Bälle stoßen sich weg ----
  /** Neuer Schlag: noch niemand gestoßen, noch nichts dazu gesagt. */
  newShot() {
    this.pushed = new Map(); // id → härtester Stoß dieses Schlags
    this.said = false;
  }

  /** Höchstens ein Spruch je Schlag: true, wenn er noch frei ist. */
  sayOnce() {
    if (this.said) return false;
    return (this.said = true);
  }

  shove(a, b, hit, x, y) {
    const by = this.names[this.shooter];
    for (const id of [a, b]) {
      if (id === this.shooter) continue;
      const before = this.pushed.get(id);
      this.pushed.set(id, Math.max(before ?? 0, hit));
      if (before !== undefined) continue;
      this.pushedBy[id] = by;
      this.head.cheer(id, 'autsch');
      this.ctx.send(id, { type: 'event', event: 'golf.push', by });
      this.syncPlayer(id);
    }
    this.spark(x, y, [this.colors[a], this.colors[b], '#FFF4DC'], Math.min(1, hit / HARD_HIT));
  }

  /** Alle Bälle liegen: Gab es nichts Wichtigeres (Geschenk, Platsch), kommt jetzt der Spruch zum Schubs. */
  shoveNote() {
    const hard = [...this.pushed].filter(([, hit]) => hit >= SHOVE_HIT).sort((p, q) => q[1] - p[1]).map(([id]) => id);
    if (!hard.length || !this.sayOnce()) return;
    const by = this.names[this.shooter];
    const name = this.names[hard[0]];
    const ball = this.logic.balls[hard[0]];
    const text = hard.length > 1 ? `${by} räumt ab!` : [`${by} schubst ${name}!`, `Platz da, ${name}!`, `Sorry, ${name}!`][this.turnSeq % 3];
    this.stamp(text, hard.length > 1 ? hard.map((id) => this.names[id]).join(' · ') : null, 'shove', [ball.x, ball.y]);
  }

  /** Aufprall-Effekt an der Berührstelle: heller Ring und ein paar Schnipsel. */
  spark(x, y, colors, strength) {
    const t = this.clock ?? 0;
    if (this.d3) return void this.d3.spark(x, y, colors, strength, t);
    this.ripple(x, y, '#FFFFFF');
    if (calm()) return;
    this.confetti = [...this.confetti.filter((p) => t - p.t0 < 1.1), ...makeConfetti(x, y, colors, t, Math.round(5 + 7 * strength), Math.random, { spread: 5, speed: 0.35 + 0.3 * strength })].slice(-40);
  }

  /** Aufprall hören: je härter, desto lauter. Kurz hintereinander zählt nur, was deutlich härter ist – sonst rattert es. */
  knock(event, hit) {
    const time = this.logic.time;
    const strength = Math.min(1, Math.max(event === 'kick' ? 0.45 : 0, hit / HARD_HIT));
    const kind = event === 'ball' ? 'clacked' : 'knocked'; // das Klacken geht nicht neben einer Bande unter
    const last = this[kind];
    const gap = strength < 0.08 ? 0.4 : 0.1; // kaum Berührtes (der Ball liegt fast an) klackt nur selten
    if (last && time - last.time < gap && strength < last.strength * 1.5) return;
    this[kind] = { time, strength };
    this.ctx.sound[KNOCKS[event]](strength);
  }

  /** Rollgeräusch des schnellsten Balls – jedes Bild, damit es mit dem Ball, bei Pause und am Bahnende sicher endet. */
  rollSound() {
    const l = this.logic;
    const eco = document.body?.classList?.contains('eco');
    let b = null;
    if (l.phase === 'rolling') for (const o of l.liveBalls) if (o.moving && o.z === 0 && (!b || Math.hypot(o.vx, o.vy) > Math.hypot(b.vx, b.vy))) b = o;
    if (this.ctx.paused || eco || this.stage !== 'play' || !b) return this.ctx.sound.roll?.();
    const zone = zoneAt(l.course, b.x, b.y);
    let v = Math.hypot(b.vx, b.vy);
    // Band: Wer mitfährt, rollt nicht, und wer davor an der Bande hängt, auch nicht
    if (zone?.type === 'belt') v = Math.min(v, Math.hypot(b.vx - zone.dir[0] * zone.speed, b.vy - zone.dir[1] * zone.speed));
    this.ctx.sound.roll?.(ROLL_ON[zone?.type] ?? 'rasen', (v - 25) / 900);
  }

  onTurnChange() {
    const l = this.logic;
    // vor dem Bahnende melden – sonst käme der Hinweis erst auf der nächsten Bahn (mit deren Maximum)
    if (l.lastPickup) {
      this.note(`${this.names[l.lastPickup]} hebt den Ball auf (max. ${l.maxStrokes} Schläge)`);
      l.lastPickup = null;
    }
    if (l.phase === 'holeDone') return this.showCard();
    this.lastCurrent = l.current;
    this.shooter = l.current;
    this.aim = null;
    this.plateQ = null; // neuer Zug: Stärketafel sucht sich ihren Platz neu
    this.plateMemo = null;
    this.turnSeq++;
    this.stopWaiting();
    if (l.current && !this.ctx.isConnected(l.current) && this.anyoneOnline()) {
      this.turnDeadline = null;
      this.renderHead();
      this.syncEveryone();
      return this.waitForPlayer(l.current);
    }
    // Wer nicht schlägt, verliert nach turnMs einen Schlag (niemand blockiert das Spiel)
    this.cancelTurn?.();
    this.turnDeadline = this.ctx.now() + this.turnMs;
    this.frozenLeft = null;
    this.cancelTurn = this.ctx.after(this.turnMs, () => this.timeoutTurn());
    this.renderHead();
    this.syncEveryone();
  }

  showCard() {
    if (this.stage === 'card') return;
    this.stopWaiting();
    this.stage = 'card';
    this.cardSince = this.ctx.now();
    this.cardUntil = this.cardSince + CARD_MS;
    this.renderCard();
    this.refs.card.hidden = false;
    this.cancelTurn?.();
    this.renderHead();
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
        this.shooter = id;
        this.newShot();
        delete this.pushedBy[id];
        this.rolling = true;
        this.frozenLeft = Math.max(0, (this.turnDeadline ?? 0) - this.ctx.now());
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
      // Vorzielen: gilt nur für den nächsten eigenen Zug dieser Partie (gleiche Partie, Bahn und Schlagzahl)
      prep: `${this.match}:${l.holeIndex}:${l.strokes[id][l.holeIndex] ?? 0}`,
      hole: l.holeIndex + 1,
      holes: l.courses.length,
      par: l.course?.par,
      strokes: l.strokes[id][l.holeIndex] ?? 0,
      total: l.total(id),
      rel: relLabel(this.relToPar(id)),
      pushed: this.pushedBy[id] ?? null,
    };
    if (this.stage === 'play' && l.current === id && l.phase === 'aim') {
      return this.ctx.send(id, { ...base, view: 'golf.aim', turn: this.turnSeq, remaining: this.turnDeadline - this.ctx.now(), turnMs: this.turnMs });
    }
    let text;
    let state = 'other';
    if (this.stage === 'intro') {
      state = 'intro';
      text = `Bahn ${base.hole}: ${this.courseName(l.course)}${this.worldName(l.course) ? ` · ${this.worldName(l.course)}` : ''}`;
    } else if (this.stage === 'card') {
      state = 'card';
      text = 'Zwischenstand auf dem Fernseher';
    } else if (l.current === id) {
      state = 'rolling';
      text = 'Der Ball rollt …';
    } else if (l.pickedUp?.has(id)) {
      state = 'picked';
      text = 'Ball aufgehoben – warte auf die anderen …';
    } else if (l.finished?.has(id)) {
      state = 'done';
      text = 'Eingelocht! Warte auf die anderen …';
      if (this.gifts[id]) base.gift = this.gifts[id];
    } else text = `${this.names[l.current] ?? '…'} ist dran`;
    // Wer auf dieser Bahn noch schlägt, darf schon zielen (der TV zeigt die Vorschau weiter nur für den aktiven Ball)
    const preaim = state === 'other' && this.stage === 'play';
    return this.ctx.send(id, { ...base, view: 'golf.wait', text, state, preaim, who: this.names[l.current] ?? null, color: this.colors[l.current] ?? null });
  }

  // ---- Darstellung ----
  buildDom() {
    // Kopfleiste: kurzer Titel auch in der Saison – sonst reicht der Platz links nicht für „Bahn 1/3 · Par 3“
    // neben „Maximilianus ist dran“ (Saison-Titel steht auf Lobbykarte, Regeln und Ergebnis)
    this.ctx.stage.innerHTML = `
      <div class="golf">
        ${stageHeadHtml({ gameId: 'golf', title: 'Minigolf', players: this.logic.players.map((p) => this.byId[p.id] ?? p) })}
        <div class="golf-scene" data-ref="scene">
          <div class="golf-world" data-ref="world">
            <canvas class="course bg" data-ref="bg"></canvas>
            <canvas class="course fg" data-ref="fg"></canvas>
          </div>
          <div class="golf-tags" data-ref="tags"></div>
          <div class="golf-label" data-ref="label"></div>
          <div class="golf-note" data-ref="note" hidden></div>
          <div class="golf-banners" data-ref="banners"></div>
          <div class="golf-card" data-ref="card" hidden></div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    this.canvas = this.refs.fg;
    this.g = this.canvas.getContext('2d');
    this.staticLayer = this.refs.bg;
    // Kulisse ist deckend → ohne Alpha-Kanal (der Compositor muss darunter nichts mischen)
    this.staticG = this.staticLayer.getContext('2d', { alpha: false });
    // Bühnengröße merken statt jedes Bild clientWidth zu lesen (das erzwänge nach DOM-Änderungen ein Layout)
    this.sceneSize = null;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => { this.sceneSize = null; });
      this.resizeObs.observe(this.refs.scene);
    }
    this.head = new StageHead(this.ctx.stage.querySelector('.stage-head'), this.logic.players.map((p) => this.byId[p.id] ?? p));
    warmAvatars(this.head.players, [{ mood: 'dran', festive: false }, { mood: 'autsch', festive: false }, { mood: 'jubel' }, { mood: 'autsch' }, { mood: 'jubel', hat: 'krone' }]);
    document.fonts?.ready?.then(() => {
      this.tagK = null;
      this.view3d?.redrawLabels();
    });
    this.view3d?.attach(this.refs.world, this.refs.tags);
  }

  // ---- 3D-Bühne (3d/view.js) – geht sie nicht oder verloren, zeichnet weiter die 2D-Bühne aus render.js ----
  open3d() {
    const probe = allowed3d() ? openSurface({ aa: false }) : null;
    if (!probe) return;
    probe.context.getExtension('WEBGL_lose_context')?.loseContext();
    this.loading3d = true;
    load3d().then(({ View3d }) => {
      if (this.gone) return;
      this.view3d = new View3d({
        host: this.refs?.world, overlay: this.refs?.tags, season: this.season, perf,
        players: this.logic.players.map((p) => ({ id: p.id, name: p.name, color: this.colors[p.id] })),
        isEco: () => document.body.classList.contains('eco'),
        onLost: () => {
          noteLoss();
          this.drop3d('Grafikkontext verloren');
        },
      });
      for (const [id, img] of Object.entries(this.images)) this.view3d.setImage(id, img);
      this.loading3d = false;
    }).catch((e) => this.drop3d(e));
  }

  close3d() {
    const v = this.view3d;
    this.view3d = null;
    this.loading3d = false;
    try {
      v?.dispose();
    } catch { /* Kontext ist schon weg */ }
  }

  /** Zurück zur 2D-Bühne – mitten in der Bahn, ohne dass das Spiel davon etwas merkt. */
  drop3d(why) {
    if (this.gone) return;
    globalThis.console?.warn('Minigolf: weiter in 2D –', why);
    this.close3d();
    if (!this.refs) return; // noch vor dem ersten Bild
    this.refs.world.classList.remove('d3', 'soon');
    if (this.shown) this.shown = '2d';
    if (this.logic.course) this.paintStatic();
  }

  /** Bahn erstmals in 3D zeigen. */
  enter3d() {
    this.view3d.show();
    this.refs.world.classList.remove('soon');
    this.refs.world.classList.add('d3');
    for (const c of [this.canvas, this.staticLayer]) c.width = c.height = 1; // Speicher der 2D-Ebenen freigeben
    this.view = null;
    this.shown = '3d';
  }

  /** Avatare als Bilder für die Fähnchen an den Bällen laden (einmal; bis dahin Anfangsbuchstabe). */
  loadAvatars() {
    if (typeof Image === 'undefined') return;
    for (const p of this.ctx.players) {
      let url = null;
      try { url = avatarThumb(p, 96); } catch { url = null; }
      if (!url) continue;
      const img = new Image();
      img.onload = () => {
        this.images[p.id] = img;
        this.tagK = null;
        this.view3d?.setImage(p.id, img);
      };
      img.src = url;
    }
  }

  /** Fähnchen/Namensschilder je Spieler in der aktuellen Auflösung (neu bei Stufenwechsel/Schrift/Avatar). */
  ensureTags(k) {
    if (this.tagK === k) return;
    this.tagK = k;
    this.tags = {};
    for (const p of this.logic.players) {
      const img = this.images[p.id] ?? null;
      const letter = (p.name?.[0] ?? '?').toUpperCase();
      this.tags[p.id] = {
        big: makeTag(img, this.colors[p.id], letter, k, 22),
        small: makeTag(img, this.colors[p.id], letter, k, 17),
        name: makeNameTag(p.name, this.colors[p.id], k),
      };
    }
  }

  /** Stand zu Par über alle fertigen Bahnen (aktuelle zählt, sobald eingelocht/aufgehoben). */
  relToPar(id) {
    const l = this.logic;
    let rel = 0;
    for (let i = 0; i <= l.holeIndex && i < l.courses.length; i++) {
      const done = i < l.holeIndex || l.finished?.has(id) || l.pickedUp?.has(id) || l.phase === 'holeDone';
      if (done && l.strokes[id][i] != null) rel += l.strokes[id][i] - l.courses[i].par;
    }
    return rel;
  }

  renderHead() {
    const l = this.logic;
    const c = l.course;
    if (!c) return;
    const holes = l.courses.length;
    const rels = Object.fromEntries(l.players.map((p) => [p.id, this.relToPar(p.id)]));
    const anyDone = l.holeIndex > 0 || l.players.some((p) => l.finished?.has(p.id));
    const best = Math.min(...Object.values(rels));
    const leaders = l.players.filter((p) => rels[p.id] === best);
    const cur = this.stage === 'play' ? l.current : null;
    let call = null;
    if (this.stage === 'intro') call = { html: esc(this.courseName(c)), sub: this.worldName(c) };
    else if (this.stage === 'card') {
      const last = l.holeIndex >= holes - 1;
      call = { html: last ? 'Endstand' : `Gleich Bahn ${l.holeIndex + 2}`, sub: last ? 'Gleich: Siegerehrung' : `Par ${l.courses[l.holeIndex + 1].par}` };
    } else if (cur) {
      const n = (l.strokes[cur][l.holeIndex] ?? 0) + (l.phase === 'aim' ? 1 : 0);
      call = {
        html: `<em>${esc(this.names[cur])}</em> ist dran`,
        sub: l.phase === 'aim' ? `Schlag ${n}` : `Schlag ${n} · rollt …`,
        color: this.colors[cur],
        avatar: avatarHtml(this.byId[cur], 56, { mood: 'dran', festive: false }),
      };
    }
    const h = this.head;
    h.setSub(this.stage === 'card' ? `Bahn ${l.holeIndex + 1}/${holes} · Zwischenstand` : `Bahn ${l.holeIndex + 1}/${holes} · Par ${c.par}`);
    // keine Runden-Punkte: „Bahn x/y“ steht schon im Untertitel (bei 18 Bahnen wären es zu viele Punkte)
    h.setCall(call);
    h.setSeats(l.players.map((p) => ({
      id: p.id,
      score: relLabel(rels[p.id]),
      dots: l.strokes[p.id][l.holeIndex] ?? 0,
      lead: anyDone && leaders.length === 1 && leaders[0].id === p.id,
      active: p.id === cur,
      off: !this.ctx.isConnected(p.id),
      done: !!(l.finished?.has(p.id) || l.pickedUp?.has(p.id)),
    })));
    this.refs.label.innerHTML = `<b>${esc(this.worldName(c))}</b><span>${esc(this.courseName(c))}</span>`;
    if (this.stage === 'intro') h.setTime(null);
    this.tickCapsule();
  }

  /** Zeit-Kapsel höchstens einmal pro Sekunde anfassen (Zug-Uhr bzw. Restzeit der Zählkarte). */
  tickCapsule() {
    if (!this.head || this.stage === 'intro') return;
    let left;
    let total;
    if (this.stage === 'card') { left = (this.cardUntil ?? 0) - this.ctx.now(); total = CARD_MS; }
    else if (this.waitingFor) { total = this.waitLimit ?? UNLOCK_GRACE_MS; left = total - (this.ctx.now() - (this.waitSince ?? 0)); }
    else if (this.frozenLeft != null && this.logic.phase !== 'aim') { left = this.frozenLeft; total = this.turnMs; }
    else if (this.turnDeadline) { left = this.turnDeadline - this.ctx.now(); total = this.turnMs; }
    else return;
    this.head.setTime(Math.max(0, left), total, { keep: true, warnAt: this.stage === 'play' ? 10 : 0 });
  }

  /** Gesicht auf der Zählkarte: vorn oder unter Par jubelt; autsch, wer auf dieser Bahn über Par am meisten gebraucht hat. */
  cardMood(id, lead) {
    const l = this.logic;
    const hole = l.players.map((p) => l.strokes[p.id][l.holeIndex]).filter((v) => v != null);
    const mine = l.strokes[id][l.holeIndex];
    if (mine == null) return 'normal';
    if (lead || mine < l.course.par) return 'jubel';
    return mine > l.course.par && mine === Math.max(...hole) ? 'autsch' : 'normal';
  }

  renderCard() {
    const l = this.logic;
    const holes = l.courses;
    const isLast = l.holeIndex === l.courses.length - 1;
    const parTo = holes.slice(0, l.holeIndex + 1).reduce((s, c) => s + c.par, 0);
    const rels = Object.fromEntries(l.players.map((p) => [p.id, this.relToPar(p.id)]));
    const best = Math.min(...Object.values(rels));
    const leaders = l.players.filter((p) => rels[p.id] === best);
    const many = holes.length > 9;
    const head = holes.map((c, i) => `<th class="${i > l.holeIndex ? 'later' : ''}${i === l.holeIndex ? ' now' : ''}">${many ? i + 1 : `Bahn ${i + 1}`}<small>Par ${c.par}</small></th>`).join('');
    const aces = [];
    const rows = l.players.map((p) => {
      const cells = holes.map((c, i) => {
        const v = l.strokes[p.id][i];
        if (v == null || i > l.holeIndex) return `<td class="later">${i > l.holeIndex ? '<i class="dash"></i>' : '–'}</td>`;
        if (v === 1) aces.push(`${p.name} auf Bahn ${i + 1}`);
        const cls = v === 1 ? 'ace' : v < c.par ? 'under' : v > c.par ? 'over' : '';
        return `<td class="${cls}${i === l.holeIndex ? ' now' : ''}"><span>${v}</span></td>`;
      }).join('');
      const lead = leaders.length === 1 && leaders[0].id === p.id;
      return `<tr class="${lead ? 'best' : ''}" style="--c:${this.colors[p.id]}">
        <td class="who"><span class="av">${lead && isDrawn(this.byId[p.id]) ? `<span class="crown">${icon('crown')}</span>` : ''}${avatarHtml(this.byId[p.id], many ? 44 : 56, { mood: this.cardMood(p.id, lead), ...(lead ? { hat: 'krone' } : {}) })}</span><span class="nm">${esc(p.name)}</span>${lead ? `<span class="stamp slam best-stamp">${isLast ? 'Sieg!' : 'Bester Stand'}</span>` : ''}</td>${cells}
        <td class="total tnum">${l.total(p.id)}</td><td class="rel tnum"><span>${relLabel(rels[p.id])}</span></td></tr>`;
    }).join('');
    const foot = aces.length
      ? `<span class="hand ace-note">Hole-in-one: ${esc(aces.join(', '))}</span>`
      : `<span class="hand">${isLast ? 'Gleich gibt es die Siegerehrung …' : 'Nächste Bahn kommt gleich …'}</span>`;
    this.refs.card.innerHTML = `
      <div class="clipboard${many ? ' many' : ''}">
        <div class="clip"></div>
        <div class="sheet">
          <div class="sheet-head"><h2>Zählkarte</h2><span class="hand">${esc(this.worldName(holes[l.holeIndex]))} · ${isLast ? 'Endstand' : `nach Bahn ${l.holeIndex + 1}`}</span></div>
          <table>
            <thead><tr><th class="who">Spieler</th>${head}<th class="sum">Schläge<small>gesamt</small></th><th class="sum">zu Par<small>Stand</small></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="sheet-foot">${foot}<b>Par gesamt ${parTo}</b></div>
        </div>
      </div>`;
  }

  /** Bahn-Ansage: zweizeilig auf Papier, lange Namen werden kleiner statt aus dem Bild zu laufen. */
  introBanner() {
    const l = this.logic;
    const c = l.course;
    const name = this.courseName(c);
    const b = document.createElement('div');
    b.className = 'banner golf-intro paper ink';
    b.innerHTML = `<span class="tape top"></span><span class="kicker">Bahn ${l.holeIndex + 1} von ${l.courses.length} · Par ${c.par}</span>
      <span class="name display">${esc(name)}</span><span class="world hand">${esc(this.worldName(c))}</span>`;
    // Schriftgröße nach Länge (max. 110 px, Karte max. 1500 px breit)
    const size = Math.max(56, Math.min(110, Math.floor(1300 / (Math.max(6, name.length) * 0.56))));
    b.style.setProperty('--fs', `${size}px`);
    this.clearBanners();
    this.refs.banners.appendChild(b);
    this.closeIntro = () => {
      this.ctx.after(INTRO_MS - 140, () => b.classList?.add('bye'));
      this.ctx.after(INTRO_MS + 200, () => b.remove?.());
    };
  }

  clearBanners() {
    for (const el of [...(this.refs.banners.children ?? [])]) if (el.classList?.contains('golf-intro')) el.remove();
  }

  /** Stempel auf der Bahn („Eingelocht!“, „Platsch!“, „Danke, Ben!“) – knallt kurz auf, dann weg. Steht dort schon einer, rückt der neue daneben. */
  stamp(text, sub, kind, at) {
    const el = document.createElement('div');
    el.className = `golf-stamp ${kind}`;
    const [W, H] = this.stageSize();
    const spot = at ? this.place(at[0], at[1]) : null;
    const x = spot ? spot[0] : STAGE_W / 2;
    // über Loch und Fahne, nicht darauf; der Spruch zum Schubs ganz oben, denn da zielt schon der Nächste
    let y = kind === 'shove' ? 80 : spot ? Math.max(130, Math.min(H - 170, spot[1] - 170)) : 300;
    const free = (v) => !this.stamps.some((s) => Math.abs(s.x - x) < 800 && Math.abs(s.y - v) < 190);
    y = [y, y + 200, y - 200, y + 400, y - 400].find((v) => v >= 80 && v <= H - 130 && free(v)) ?? y;
    const mark = { x, y };
    this.stamps.push(mark);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.innerHTML = `<span class="stamp slam">${esc(text)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}`;
    this.refs.banners.appendChild(el);
    // nie aus dem Bild: nach dem Einfügen messen und einrücken (einmalig, kein Layout pro Bild)
    const half = (el.offsetWidth || 0) / 2 + 64; // Luft zum Bildrand (der Stempel ist gedreht und schlägt größer auf)
    if (spot && half > 64) el.style.left = `${Math.max(half, Math.min(W - half, x))}px`;
    this.ctx.after(1900, () => {
      el.remove?.();
      this.stamps = this.stamps.filter((s) => s !== mark);
    });
  }

  /** Spielhinweis als Papierzettel unten in der Szene (statt allgemeinem Toast). */
  note(text) {
    const n = this.refs.note;
    n.textContent = text;
    n.hidden = false;
    this.cancelNote?.();
    this.cancelNote = this.ctx.after(3200, () => { n.hidden = true; });
  }

  banner(text) {
    this.note(text);
  }

  /** Papier-Konfetti am Loch (Sparmodus: keins). */
  burst(x, y, color) {
    if (document.body?.classList?.contains('eco')) return;
    const cols = [color, '#FFD23F', '#FFF4DC', this.season ? '#F2C14E' : '#3FBF7F'];
    if (this.d3) return void this.d3.burst(x, y, cols, this.clock ?? 0);
    this.confetti = [...(this.confetti ?? []).filter((p) => this.clock - p.t0 < 1.1), ...makeConfetti(x, y, cols, this.clock ?? 0)].slice(-40);
  }

  /** Feldpunkt → Bühnen-px (in beiden Darstellungen); null, solange noch nichts gezeichnet ist. */
  place(x, y) {
    if (this.d3?.scene.home) return this.d3.place(x, y);
    const v = this.view;
    return v ? [x * v.s + v.ox, y * v.s + v.oy] : null;
  }

  /** Neue Bahn: 2D-Ebenen (Kulisse + Bahn) gleich malen; in 3D entsteht sie Schritt für Schritt in draw(). */
  renderStatic() {
    this.zoomPending = false;
    this.refs.world.classList?.remove('zoom');
    if (this.view3d || this.loading3d) this.refs.world.classList?.add('soon'); // die alte Bahn verschwindet schon
    else this.paintStatic();
    this.trails = {};
    this.fx = [];
    this.confetti = [];
    this.sinking = {};
    this.plateQ = null;
  }

  /**
   * Gemessene Bühnengröße; ohne Layout (versteckt, Messplatz) die feste TV-Bühne. Gemessen wird nur nach einer
   * Größenänderung (ResizeObserver), sonst gilt der gemerkte Wert.
   */
  stageSize() {
    if (this.sceneSize && this.resizeObs) return this.sceneSize;
    const sc = this.refs.scene;
    const W = sc.clientWidth;
    const H = sc.clientHeight;
    const ok = W >= 480 && H >= 270 && W <= 4096 && H <= 4096;
    // ungültige Messung (noch kein Layout) nicht merken – im nächsten Bild erneut messen
    if (ok) this.sceneSize = [W, H];
    return ok ? [W, H] : [STAGE_W, STAGE_H];
  }

  /** Bühnengröße messen, Bahn einpassen und Kulisse + Bahn in der aktuellen Auflösung malen. */
  paintStatic() {
    const [W, H] = this.stageSize();
    const c = this.logic.course;
    this.view = fitView(c, W, H);
    this.staticK = perf.resolution();
    const v = this.view;
    const g = sizeCanvas(this.staticLayer, W, H, this.staticK, this.staticG);
    g.clearRect(0, 0, W, H);
    this.deco = paintBackdrop(g, c, this.logic.holeIndex + 1, v, { season: this.season });
    g.save();
    g.transform(v.s, 0, 0, v.s, v.ox, v.oy);
    paintCourse(g, c, this.logic.holeIndex + 1, { season: this.season, u: 1 / v.s });
    g.restore();
  }

  /**
   * Stärketafel im freien Quadranten neben dem aktiven Ball (Feldkoordinaten der Mitte). Freigehalten werden
   * Pfeil + Verlängerung bis zur ersten Bande, Fähnchen und Namensschild; der Quadrant bleibt (Hysterese),
   * bis die Richtungslinie deutlich hineinragt.
   */
  platePos(b, aim, W, H) {
    // nur neu rechnen, wenn sich Ziel, Ball, Bühne oder Fähnchen ändern (das Handy schickt ~20 Ziele/s, der TV malt 60 Bilder/s)
    const key = `${aim.angle}|${aim.power}|${b.x}|${b.y}|${W}|${H}|${this.tagK}|${this.view.s}`;
    if (this.plateMemo?.key === key) return this.plateMemo.at;
    const v = this.view;
    const s = v.s;
    const sx = (x) => x * s + v.ox;
    const sy = (y) => y * s + v.oy;
    const bx = sx(b.x);
    const by = sy(b.y);
    const len = aimLength(aim.power);
    const wall = firstWallDistance(this.logic.course, b.x, b.y, aim.angle);
    const reach = Math.min(Math.max(len + AIM_DOTS, wall + 24), 1200) * s;
    const avoid = [];
    const tag = this.tags?.[this.logic.current];
    if (tag) {
      const k = this.tagK || 1;
      const lay = tagLayout(bx, by, { tw: tag.big.width / k, nw: tag.name.width / k, nh: tag.name.height / k, flip: by < 120, minX: 8, maxX: W - 8 });
      avoid.push({ cx: lay.tx, cy: lay.ty, w: lay.tw, h: lay.tw });
      avoid.push({ cx: lay.nx + lay.nw / 2, cy: lay.ny + lay.nh / 2, w: lay.nw, h: lay.nh });
    }
    const p = placePowerPlate({ bx, by, angle: aim.angle, reach, bounds: { x0: 12, y0: 12, x1: W - 12, y1: H - 90 }, avoid, prev: this.plateQ });
    this.plateQ = p.q;
    const at = { x: (p.cx - v.ox) / s, y: (p.cy - v.oy) / s };
    this.plateMemo = { key, at };
    return at;
  }

  /** Kurzer Ring-Effekt (Einlochen, Platsch) an einer Stelle. */
  ripple(x, y, color) {
    this.fx = (this.fx ?? []).filter((f) => this.clock - f.t0 < 1);
    this.fx.push({ x, y, t0: this.clock ?? 0, color });
  }

  /** Fehler in der 3D-Darstellung beenden nie das Spiel, sondern nur das 3D. */
  guard3d(fn) {
    try {
      fn();
    } catch (e) {
      this.drop3d(e);
    }
  }

  draw(t) {
    this.clock = t;
    const c = this.logic.course;
    if (!c) return;
    if (this.introWaits && this.shown) this.startIntro(); // das erste Bild der Bahn steht
    // auf 3D warten – aber nicht ewig, und mitten in einer 2D-Bahn wird nicht mehr gewechselt
    const wait = !this.shown && t - this.waitsSince < LOAD_MAX_S;
    if (this.view3d && this.shown !== '2d' && (this.shown || wait)) return this.guard3d(() => this.draw3d(t));
    if (this.loading3d && wait) return;
    if (!this.shown) {
      this.refs.world.classList.remove('soon', 'd3');
      this.view = null;
      this.shown = '2d';
    }
    this.draw2d(t, c);
    if (this.view3d) this.guard3d(() => this.prepareNext());
  }

  /** Hinter der Zählkarte die nächste Bahn vorbereiten. */
  prepareNext() {
    const i = this.logic.holeIndex + 1;
    const next = this.logic.courses[i];
    if (this.stage === 'card' && next && this.ctx.now() - this.cardSince > PREPARE_AFTER_MS) this.view3d.prepare(next, i + 1, ...this.stageSize());
  }

  draw3d(t) {
    const l = this.logic;
    if (this.shown) this.prepareNext();
    else if (!this.view3d.prepare(l.course, l.holeIndex + 1, ...this.stageSize())) return;
    else this.enter3d();
    this.tickCapsule();
    const balls = l.players.map(({ id }) => ({
      id,
      ball: l.balls[id],
      active: id === l.current && this.stage === 'play',
      // am Abschlag und nicht dran: liegt am Rand der Matte bereit, ohne Schild
      waiting: !(id === l.current && this.stage === 'play') && !l.inPlay.has(id) && !l.finished.has(id),
    }));
    const [W, H] = this.stageSize();
    this.view3d.draw({ balls, time: l.time, aim: this.aim, playing: this.stage === 'play' && l.phase === 'aim', calm: calm() }, t, W, H);
  }

  draw2d(t, c) {
    const l = this.logic;
    if (!this.view) this.paintStatic();
    const k = perf.resolution();
    const [W, H] = this.stageSize();
    if (k !== this.staticK || W !== this.view.W || H !== this.view.H) this.paintStatic(); // Stufe/Größe gewechselt
    const v = this.view;
    const g = sizeCanvas(this.canvas, W, H, k, this.g);
    g.clearRect(0, 0, W, H);
    this.tickCapsule();
    const eco = document.body.classList.contains('eco');
    const still = eco || calm();
    // Einloch-Zoom: die ganze Szene (beide Ebenen) per CSS-Transform – kostet kein Neumalen
    if (this.zoomPending) {
      this.zoomPending = false;
      const w = this.refs.world;
      w.style.transformOrigin = `${c.hole[0] * v.s + v.ox}px ${c.hole[1] * v.s + v.oy}px`;
      w.classList.remove('zoom');
      void w.offsetWidth;
      if (!still) w.classList.add('zoom');
    }
    const u = 1 / v.s;
    g.setTransform(k * v.s, 0, 0, k * v.s, k * v.ox, k * v.oy);

    for (const z of c.zones ?? []) {
      if (z.type === 'belt') drawBelt(g, z, l.time, u);
      else if (z.type === 'wind') drawWind(g, z, l.time, u);
    }
    for (const [i, p] of (c.portals ?? []).entries()) {
      const col = PORTAL_COLORS[i % PORTAL_COLORS.length];
      for (const [x, y] of [p.a, p.b]) drawPortal(g, x, y, p.r ?? PORTAL_R, col, t, u);
    }
    for (const s of c.spinners ?? []) drawSpinner(g, s, l.time, u, this.season);
    for (const m of c.movers ?? []) drawMover(g, m, l.time, u, this.season);
    drawRipples(g, this.fx ?? [], t, u);

    // Bälle (aktueller zuletzt, damit er oben liegt)
    const order = l.players.map((p) => p.id).sort((a) => (a === l.current ? 1 : -1));
    const shown = [];
    for (const id of order) {
      const b = l.balls?.[id];
      const trail = (this.trails[id] ?? (this.trails[id] = []));
      if (!b || b.sunk || b.off) {
        trail.length = 0;
        const age = t - (this.sinking[id] ?? -Infinity);
        if (b?.sunk && !still && age >= 0 && age < SINK_S) drawSinking(g, c.hole, this.colors[id], age / SINK_S, { u, k });
        continue;
      }
      if (b.moving) {
        const last = trail[trail.length - 1];
        // Sprung (Portal, Wasser zurück) → Spur neu beginnen
        if (last && Math.hypot(last[0] - b.x, last[1] - b.y) > 60) trail.length = 0;
        trail.push([b.x, b.y]);
        if (trail.length > 16) trail.shift();
      } else if (trail.length) trail.splice(0, 2);
      drawTrail(g, trail, this.colors[id], u);
      const cur = id === l.current && this.stage === 'play';
      if (cur && l.phase === 'aim') {
        const pulse = (t * 0.85) % 1;
        g.strokeStyle = this.colors[id];
        g.globalAlpha = 1 - pulse;
        g.lineWidth = 5 * u;
        g.beginPath();
        g.arc(b.x, b.y, (BALL_SCREEN_R + 4 + pulse * 26) * u, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      }
      if (this.season && !eco && b.moving && zoneAt(c, b.x, b.y)?.type === 'snow') {
        g.fillStyle = '#ffffffaa';
        for (let j = 0; j < 7; j++) {
          const a = t * 12 + j * 4;
          g.beginPath();
          g.arc(b.x + Math.cos(a) * 18 * u, b.y + Math.sin(a) * 14 * u, (2 + (j % 3)) * u, 0, Math.PI * 2);
          g.fill();
        }
      }
      const dim = this.stage === 'play' && !cur && !b.moving;
      // hüpft er über die Lochkante, hebt er kurz ab; das Einsinken zeigt erst drawSinking (nach „sunk“)
      drawBall(g, b.x, b.y - Math.max(0, b.z), this.colors[id], { alpha: dim ? 0.55 : 1, u, k });
      shown.push({ id, b, cur, dim });
    }

    drawFlag(g, c.hole, t, l.holeIndex + 1, u);

    // Fähnchen mit Avatar an jedem Ball, Namensschild am Aktiven
    this.ensureTags(k);
    for (const { id, b, cur, dim } of shown) {
      const tag = this.tags?.[id];
      if (!tag) continue;
      const flip = b.y * v.s + v.oy < 120;
      // Bildränder in Feldkoordinaten (8 px Luft), damit das Namensschild nie hinausläuft
      drawTag(g, b.x, b.y, cur ? tag.big : tag.small, { u, k, alpha: dim ? 0.6 : 1, name: cur ? tag.name : null, flip, minX: (8 - v.ox) / v.s, maxX: (W - 8 - v.ox) / v.s });
    }

    // Zielhilfe
    const cb = l.currentBall;
    if (this.aim && cb && l.phase === 'aim' && this.stage === 'play') {
      const plate = this.platePos(cb, this.aim, W, H);
      drawAim(g, cb.x, cb.y, this.aim.angle, this.aim.power, this.colors[l.current], t, u, plate);
    }
    if (this.confetti?.length) this.confetti = drawConfetti(g, this.confetti, t, u);

    g.setTransform(k, 0, 0, k, 0, 0);
    if (!eco && this.deco?.snow) drawSnow(g, t, W, H);
  }
}
