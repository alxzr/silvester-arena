// Korkenknall – TV-Seite: alle schießen gleichzeitig Sektkorken auf Ballons, Sterne & Co.
// Die Handys schicken nur Schüsse (Winkel, Kraft) – simuliert wird ausschließlich hier.
import { icon } from '../../shared/icons.js';
import { KorkGame, W, H, DURATIONS, RELOAD, JAM, LUCKY_TIME, TARGETS, PYRAMID_BONUS, BOMB_PENALTY, muzzle, tiltOf } from './logic.js';
import { SOLO_RECORD, orList } from '../kit/howto.js';
import { paintScene, sprites, resetSprites, bottleSprite, drawTarget, drawTray, drawCork, drawBottle, drawCounterFront, pushTrail, decoRandom, Fx, SkyFireworks, BALLOON_COLORS, COMBO_SIGN, FONT, GOLD, JAM_TEXT, LUCKY_GREEN, MINUS, PAPER, TAG_Y, TEXTS, comboSize, pointSize } from './render.js';
import { EXTRAS, allowed as allowed3d, closeSurface, noteLoss, openSurface, qualityFor, wish } from './3d/support.js';
import { TagCache, drawNameTag, SCENE_TOP } from '../kit/bits.js';
import { stageHeadHtml, StageHead } from '../../tv/stage.js';
import { topOf } from '../../core/highlights.js';
import { esc } from '../../tv/dom.js';
import { seasonInfo } from '../kit/season.js';
import { perf, sizeCanvas } from '../../tv/perf.js';
import { FAME_KEY, parseFame, soloRecord, optionsKey } from '../../tv/fame.js';

const READY_MS = 3200;
const END_MS = 2400;
/** 3D baut sich in kleinen Schritten auf: so viele ms je Bild. Regelkarte und Countdown laufen solange weiter. */
const BUILD_MS = 12;
/** So lange nach „Knall!“ darf 3D noch übernehmen (in einem ruhigen Moment); danach bleibt diese Partie in 2D. */
const LATE_S = 5;
/** three.js und die 3D-Bühne kommen erst, wenn ein Gerät sie zeigen kann (und nie aufs Handy). */
const load3d = () => import('./3d/view.js');
/** Canvas-Höhe: Spielfeld (H) plus Kulisse darüber bis zur Kopfleiste – füllt die ganze Bühne (992 px). */
const CH = H + SCENE_TOP;

const def = {
  id: 'kork',
  title: 'Korkenknall',
  mood: 'action', // Musik: treibend (Actionspiel, nicht die ruhige Rätselmusik)
  blurb: 'Alle schießen gleichzeitig Sektkorken: Ballons platzen lassen, Sterne und Glücksschweine treffen – aber bloß keine Böller!',
  howto: (n) => ({
    goal: n === 1 ? 'Schieß mit Sektkorken so viele Punkte wie möglich.' : 'Schieß mit Sektkorken mehr Punkte als alle anderen.',
    play: ['Am Handy wie eine Schleuder zurückziehen und loslassen – Plopp! Weiter ziehen = kräftiger.', n === 1 ? `Du hast ${orList(DURATIONS)} Sekunden, je nach Einstellung.` : `Alle schießen gleichzeitig – ${orList(DURATIONS)} Sekunden lang, je nach Einstellung.`],
    points: [
      `Ballon ${TARGETS.balloon.points} · Goldballon ${TARGETS.goldBalloon.points} · Sektglas ${TARGETS.glass.points} · Stern ${TARGETS.star.points} · Glücksschwein ${TARGETS.pig.points}. Kleeblatt: ${TARGETS.clover.points} Punkte, danach ${LUCKY_TIME} Sekunden lang doppelte Punkte für jedes Ziel (Kombo und Pyramide zählen einfach).`,
      `Ab dem dritten schnellen Treffer in Folge Kombo-Bonus (bis +4). Ganze Gläserpyramide abgeräumt: +${PYRAMID_BONUS}.`,
    ],
    special: [
      `Böller kosten bis zu ${BOMB_PENALTY} Punkte und blockieren deine Flasche ${String(JAM).replace('.', ',')} Sekunden – Kombo und Kleeblatt-Glück sind dann weg.`,
      'In den letzten 10 Sekunden fliegen mehr Sterne, Schweine und Goldballons.',
      n === 1 && SOLO_RECORD,
    ],
  }),
  minPlayers: 1,
  maxPlayers: 4,
  kind: 'action', // Spielart auf Karte und Plakat (web/core/game-meta.js)
  duration: { rounds: 1, time: 'time', base: 6 }, // grobe Dauer: Spielzeit + Startzählen und Schluss (ca. 6 s)
  options: [
    { key: 'time', label: 'Spielzeit', choices: DURATIONS.map((s) => ({ value: s, label: `${s} s` })), default: 60 },
  ],
  create: (ctx) => new KorkTv(ctx),
};
export default def;

/**
 * Solo-Bestwert zum Anzeigen im Spiel. Er steht (nach 3.1) in der Ruhmeshalle (Solo-Rekorde, tv/fame.js) – dort wird
 * er nach dem Spiel auch gespeichert; der alte eigene Wert wird beim Start übernommen (tv/fame-page.js).
 */
function loadBest(options) {
  try {
    return soloRecord(parseFame(localStorage.getItem(FAME_KEY)), 'kork', optionsKey(def, options))?.value || 0;
  } catch { return 0; }
}

class KorkTv {
  constructor(ctx) {
    this.ctx = ctx;
    this.logic = new KorkGame({ players: ctx.players, duration: Number(ctx.options.time) || 60 });
    this.byId = Object.fromEntries(ctx.players.map((p) => [p.id, p]));
    this.season = seasonInfo(ctx).season;
    this.stage = 'ready'; // ready | play | over | done
    this.fx = new Fx();
    this.sky = this.season ? new SkyFireworks() : null;
    this.lastSecond = null;
    this.tags = new TagCache();
    this.solo = ctx.players.length === 1;
    this.best = this.solo ? loadBest(ctx.options) : 0;
    /** Darstellungsdaten je Korken (Flugspur, Startrichtung) – getrennt von der Logik, die sie nie liest. */
    this.looks = new WeakMap();
    /** Reduzierte Bewegung (System): wie Sparmodus nur Endzustände, keine Zusatzanimation. */
    this.reduce = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    // Je Flasche: Schild und Zusatz („Kombo ×4“), neu nur bei Änderung – und die Flächen, die Einblendungen frei lassen
    this.signs = this.logic.bottles.map((b) => ({ x: b.x, y: 0, spr: null, mark: '', tag: null, text: '', name: { x: b.x, y: 0, w: 0, h: 0 }, extra: { x: b.x, y: TAG_Y - 82, w: 0, h: 0 } }));
    this.blocked = [];
    this.gains = null; // Punkte dieses Bildes, die noch in die Kopfleiste müssen
    ctx.sound?.warm?.();
    this.open3d(); // schon jetzt: Während der Regelkarte ist Zeit, three.js und die Bühne vorzubereiten
  }

  // ---- 3D-Bühne (3d/view.js) – geht sie nicht oder verloren, zeichnet weiter die 2D-Bühne aus render.js ----
  open3d() {
    if (!this.ctx.loop || !allowed3d(perf)) return;
    const surface = openSurface();
    if (!surface) return;
    this.surface = surface; // gehört dem Spiel, bis die Ansicht sie übernimmt
    this.stopBuild = this.ctx.loop(() => this.build3d());
    const fonts = globalThis.document?.fonts?.load ? Promise.race([document.fonts.load(`800 40px ${FONT}`), new Promise((ok) => { setTimeout(ok, 1500); })]) : null;
    Promise.all([load3d(), fonts]).then(([{ KorkView }]) => {
      if (!this.surface) return; // inzwischen vorbei oder aufgegeben
      this.pending = new KorkView({ surface, players: this.ctx.players, season: this.season, perf, onLost: () => this.drop3d('Grafikkontext verloren') });
      this.surface = null;
    }).catch((e) => this.drop3d(e));
  }

  /** Ein Bild lang weiterbauen; fertig → zeigen, sobald es passt. */
  build3d() {
    const view = this.pending;
    if (!allowed3d(perf) || this.stage === 'over' || (this.stage === 'play' && this.logic.t > LATE_S && wish() !== '3d')) return this.close3d();
    if (!view) return;
    this.guard3d(() => {
      if (view.steps) perf.pause(); // diese Bilder sagen nichts darüber, wie flüssig das Spiel läuft
      if (view.build(BUILD_MS) && this.root && this.quiet) this.enter3d();
    });
  }

  /** Zielt gerade niemand und fliegt kein Korken? Nur dann darf sich am Bild etwas umstellen. */
  get quiet() {
    if (this.stage !== 'play') return true;
    if (this.logic.corks.length) return false;
    for (const b of this.logic.bottles) if (b.aim) return false;
    return true;
  }

  enter3d() {
    this.stopBuild?.();
    this.view3d = this.pending;
    this.pending = null;
    this.view3d.attach(this.refs.world, this.refs.tags);
    this.fx.useSheet(this.view3d.scene.texts, this.view3d.quality.bits);
    this.forgetSigns();
    this.root.classList.add('d3');
    for (const c of [this.bgCanvas, this.fgCanvas]) c.width = c.height = 1; // Speicher zurück; 2D malt sie bei Bedarf neu
    this.painted = false;
    perf.wantExtras(true, EXTRAS);
  }

  close3d() {
    this.stopBuild?.();
    this.stopBuild = null;
    const { view3d, pending, surface } = this;
    this.view3d = this.pending = this.surface = null;
    if (view3d) perf.wantExtras(false);
    for (const v of [view3d, pending]) {
      try {
        v?.dispose();
      } catch { /* Kontext ist schon weg */ }
    }
    if (surface) closeSurface(surface);
  }

  /** Zurück zur 2D-Darstellung, mitten im Spiel, ohne dass es davon etwas merkt. why: Fehler (Sparmodus: ohne) */
  drop3d(why) {
    if (this.gone) return;
    if (why) {
      noteLoss(); // nach dem zweiten Mal wird es gar nicht mehr versucht
      globalThis.console?.warn('Korkenknall: weiter in 2D –', why);
    }
    const was = !!this.view3d;
    this.close3d();
    if (!was) return;
    this.fx.useSheet(null);
    this.forgetSigns();
    this.root?.classList.remove('d3');
  }

  /** Fehler in der 3D-Darstellung beenden nie das Spiel, sondern nur das 3D. */
  guard3d(fn) {
    try {
      fn();
    } catch (e) {
      this.drop3d(e);
    }
  }

  hasPlayer(id) {
    return id in this.byId;
  }

  start() {
    this.buildDom();
    this.ctx.loop((dt, now) => this.frame(dt, now / 1000));
    // 3 – 2 – 1 – Knall! (je Ziffer groß; über die Spieluhr, steht also bei Pause still)
    for (const [i, n] of ['3', '2', '1'].entries()) {
      this.ctx.after(i * 1050, () => {
        if (this.stage !== 'ready') return;
        this.call(n, 'count');
        if (i) this.ctx.sound.tick();
      });
    }
    this.ctx.sound.bigTick();
    this.syncEveryone();
    this.later(READY_MS, () => this.beginPlay());
  }

  destroy() {
    this.gone = true;
    this.close3d(); // vor dem Ergebnis: Das Podest öffnet gleich seine eigene Fläche
  }

  later(ms, fn) {
    this.cancelStage?.();
    this.cancelStage = this.ctx.after(ms, fn);
  }

  beginPlay() {
    if (this.stage !== 'ready') return;
    this.cancelStage?.();
    this.stage = 'play';
    this.call('Knall!', 'go');
    this.ctx.sound.plop?.(0.8);
    this.ctx.sound.ding();
    this.syncEveryone();
  }

  onSkip() {
    if (this.stage === 'ready') return this.beginPlay();
    if (this.stage === 'play') {
      this.logic.t = this.logic.duration;
      return this.endPlay();
    }
    if (this.stage === 'over') return this.finishGame();
  }

  onPause() {
    for (const b of this.logic.bottles) b.aim = null;
  }

  onPlayerLeft(id) {
    this.logic.setAway(id, true);
    this.updateHead();
  }

  onPlayerReturned(id) {
    this.logic.setAway(id, false);
    this.updateHead();
  }

  onMessage(id, msg) {
    if (this.stage !== 'play') return;
    if (msg.action === 'aim') {
      this.logic.setAim(id, msg.angle, msg.power);
      return;
    }
    if (msg.action === 'shoot') {
      const c = this.logic.shoot(id, msg.angle, msg.power);
      const b = this.logic.byId[id];
      if (!c) {
        this.notify(id, 'denied');
        return;
      }
      const m = muzzle(b.x, b.angle);
      this.looks.set(c, { trail: [[c.x, c.y]], a0: Math.atan2(c.vy, c.vx) });
      this.fx.shreds(m.x, m.y, tiltOf(b.angle) - Math.PI / 2); // entlang der Halsachse
      this.ctx.sound.plop?.(Number(msg.power) || 0.5);
      this.notify(id, 'shot');
      this.root.dataset.shots = this.logic.bottles.reduce((n, x) => n + x.stats.shots, 0);
    }
  }

  // ---- Spiel ----
  frame(dt, t) {
    if (this.stage === 'play') {
      for (const e of this.logic.update(dt)) this.onEvent(e);
      if (this.gains) this.updateHead();
      for (const c of this.logic.corks) {
        const look = this.looks.get(c);
        if (look) pushTrail(look.trail, c.x, c.y);
      }
      if (this.logic.over) this.endPlay();
      const sec = Math.ceil(this.logic.left);
      if (sec !== this.lastSecond) {
        this.lastSecond = sec;
        this.tickCapsule();
        if (sec === 10 && this.stage === 'play') {
          this.call('Schluss-Sprint!', 'rush', 'Sternenregen');
          this.ctx.sound.fanfare();
        }
        if (sec <= 5 && sec > 0) this.ctx.sound.tick();
      }
    }
    this.draw(dt, t);
  }

  onEvent(e) {
    const s = this.ctx.sound;
    const color = (id) => this.byId[id]?.color ?? '#FFF4DC';
    if (e.type === 'hit') {
      if (e.kind === 'balloon' || e.kind === 'goldBalloon') {
        s.pop?.();
        this.fx.pop(e.x, e.y, e.kind === 'goldBalloon' ? '#FFD23F' : BALLOON_COLORS[e.color % 5]);
        if (e.kind === 'goldBalloon') this.fx.sparkle(e.x, e.y);
      } else if (e.kind === 'glass') {
        s.clink?.();
        this.fx.shards(e.x, e.y);
      } else if (e.kind === 'star') {
        s.golden?.();
        this.fx.sparkle(e.x, e.y, '#FFD23F', 18);
      } else if (e.kind === 'clover') {
        s.golden?.();
        this.fx.sparkle(e.x, e.y, '#3FBF7F', 18);
        this.fx.popup(e.x, e.y + 70, TEXTS.lucky, LUCKY_GREEN, 40);
      } else if (e.kind === 'pig') {
        s.oink?.();
        this.fx.confetti(e.x, e.y, 24);
        this.fx.ring(e.x, e.y, '#FF9DB8', 130);
      }
      // Treffer kurz am Ziel markieren, Punkte in Spielerfarbe daneben (zur Bildmitte hin)
      this.fx.mark(e.x, e.y, color(e.id));
      this.fx.popup(e.x + (e.x < W / 2 ? 112 : -112), e.y - 30, `+${e.points}`, color(e.id), pointSize(e.points));
      this.addGain(e.id, e.points);
      // Höchstens ein Zusatz pro Treffer: Mehrfachtreffer schlägt Kombo
      if (e.multi >= 2) this.fx.popup(e.x, e.y + 30, e.multi === 2 ? TEXTS.double : TEXTS.spear(e.multi), PAPER, 40);
      else if (e.combo >= 3) this.fx.popup(e.x, e.y + 30, TEXTS.combo(e.combo), GOLD, comboSize(e.combo));
      if (e.combo >= 3) s.combo?.(e.combo);
      this.notify(e.id, 'hit', { points: e.points, combo: e.combo, kind: e.kind });
    } else if (e.type === 'pyramid') {
      s.fanfare();
      this.fx.confetti(e.x, e.y, 36);
      this.fx.popup(e.x, e.y - 40, TEXTS.pyramid, GOLD, 64);
      this.addGain(e.id, e.points);
      this.notify(e.id, 'pyramid', { points: e.points });
    } else if (e.type === 'boom') {
      s.boom();
      this.fx.boom(e.x, e.y);
      for (const p of e.popped) {
        if (p.kind === 'glass') this.fx.shards(p.x, p.y);
        else this.fx.pop(p.x, p.y, p.kind === 'goldBalloon' ? '#FFD23F' : BALLOON_COLORS[(p.color ?? 0) % 5]);
      }
      if (e.lost) this.fx.popup(e.x, e.y - 120, `−${e.lost}`, MINUS, 66);
      this.addGain(e.id, -e.lost);
      const b = this.logic.byId[e.id];
      this.fx.puff(b.x, 640);
      this.notify(e.id, 'boom', { lost: e.lost });
    } else if (e.type === 'miss') {
      this.fx.puff(e.x, H - 20);
    }
  }

  /** Punkte fürs Bild sammeln: Treffen mehrere zugleich, richtet sich die Kopfleiste nur einmal neu aus. */
  addGain(id, points) {
    if (!this.gains) this.gains = {};
    this.gains[id] = (this.gains[id] ?? 0) + points;
  }

  /** Kurzes Signal ans Handy (Vibration, Punktestand, Nachladezeit), ohne die Ansicht neu aufzubauen. */
  notify(id, what, extra = {}) {
    const b = this.logic.byId[id];
    if (!b || !this.ctx.isConnected(id)) return;
    this.ctx.send(id, { type: 'event', event: 'kork', what, score: b.score, cooldown: Math.round(this.logic.cooldown(id) * 1000), jam: b.jam > 0, ...extra });
  }

  endPlay() {
    if (this.stage !== 'play') return;
    this.stage = 'over';
    this.onPause();
    this.head?.setTime(0, this.logic.duration * 1000, { keep: true });
    const top = this.logic.ranking()[0];
    if (this.solo && top && top.score > this.best) {
      this.call(this.best ? 'Neuer Rekord!' : 'Rekord aufgestellt!', 'record', `${top.score} ${top.score === 1 ? 'Punkt' : 'Punkte'}`);
      this.newBest = top.score; // gespeichert wird beim Eintragen in die Ruhmeshalle (Spielende)
    } else this.call('Zeit um!', 'end');
    this.ctx.sound.fanfare();
    this.updateHead();
    this.syncEveryone();
    this.later(END_MS, () => this.finishGame());
  }

  /**
   * Abbruch durch die Leitung in den END_MS zwischen „Zeit um“ und Ergebnis: Ein schon angesagter Solo-Rekord wird
   * erst beim Spielende gespeichert – darum dann regulär beenden statt verwerfen. @returns {boolean} beendet
   */
  finishNow() {
    if (this.stage !== 'over' || this.newBest == null) return false;
    this.finishGame();
    return true;
  }

  finishGame() {
    if (this.stage === 'done') return;
    this.cancelStage?.();
    this.stage = 'done';
    const ranking = this.logic.ranking().map((r) => ({ id: r.id, place: r.place, scoreLabel: `${r.score} ${r.score === 1 ? 'Punkt' : 'Punkte'}`, score: r.score })); // score: Rekorde der Ruhmeshalle
    this.ctx.finish(ranking, this.highlights());
  }

  highlights() {
    const name = (id) => this.byId[id]?.name ?? '?';
    const bottles = this.logic.bottles;
    const st = (k) => Object.fromEntries(bottles.map((b) => [b.id, b.stats[k]]));
    const acc = Object.fromEntries(bottles.filter((b) => b.stats.shots >= 5).map((b) => [b.id, Math.round(this.logic.accuracy(b.id) * 100)]));
    const out = [];
    // höchstens drei Karten; ein Titel mit Gleichstand kommt nur ganz oder gar nicht
    const add = (list) => {
      if (list.length && out.length + list.length <= 3) out.push(...list);
    };
    add(topOf(acc, { min: 1 }).map((id) => ({ id, icon: 'target', title: 'Scharfschütze', text: `${name(id)} traf mit ${acc[id]} % der Korken` })));
    add(topOf(st('bombs')).map((id) => ({ id, icon: 'flame', title: 'Böllerkönig', text: `${name(id)} erwischte ${st('bombs')[id]}× einen Böller` })));
    add(topOf(st('lucky')).map((id) => ({ id, icon: 'clover', title: 'Glückspilz', text: `${name(id)} traf ${st('lucky')[id]}× Glücksschwein oder Kleeblatt` })));
    add(topOf(st('bestCombo'), { min: 4 }).map((id) => ({ id, icon: 'bolt', title: 'Kombo-Kanone', text: `${name(id)} schaffte eine ${st('bestCombo')[id]}er-Kombo` })));
    return out;
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.ctx.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const b = this.logic.byId[id];
    if (!b) return;
    const base = { type: 'view', theme: 'kork', score: b.score, color: this.byId[id].color };
    if (this.stage === 'ready' || this.stage === 'play') {
      return this.ctx.send(id, {
        ...base,
        view: 'kork.pad',
        ready: this.stage === 'ready',
        left: Math.round(this.logic.left * 1000),
        total: this.logic.duration * 1000,
        cooldown: Math.round(this.logic.cooldown(id) * 1000),
        jam: b.jam > 0,
        reloadMs: RELOAD * 1000,
        jamMs: JAM * 1000,
        best: this.solo ? this.best : null,
      });
    }
    const r = this.logic.ranking();
    const place = r.find((x) => x.id === id)?.place;
    const acc = Math.round(this.logic.accuracy(id) * 100);
    const text = this.solo ? (this.newBest ? 'Neuer Rekord!' : 'Zeit um!') : `Zeit um! Platz ${place}`;
    return this.ctx.send(id, { ...base, view: 'kork.wait', text, shots: b.stats.shots, acc, hits: b.stats.hits });
  }

  // ---- Darstellung ----
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="kork">
        ${stageHeadHtml({ gameId: 'kork', title: 'Korkenknall', sub: 'Dachterrasse', players: this.ctx.players })}
        <div class="kork-scene">
          <canvas class="kork-bg" width="${W}" height="${CH}"></canvas>
          <canvas class="kork-fg" width="${W}" height="${CH}"></canvas>
          <div class="kork-world" data-ref="world"></div>
          <div class="kork-tags" data-ref="tags"></div>
          <div class="kork-banners" data-ref="banners"></div>
        </div>
      </div>`;
    const root = this.ctx.stage.querySelector('.kork');
    this.root = root;
    if (globalThis.location?.search.includes('debug')) globalThis.__kork = this; // Test-Haken (Screenshots)
    root.dataset.shots = 0;
    this.refs = Object.fromEntries([...root.querySelectorAll('[data-ref]')].map((e) => [e.dataset.ref, e]));
    this.fgCanvas = root.querySelector('.kork-fg');
    this.fg = this.fgCanvas.getContext('2d');
    this.bgCanvas = root.querySelector('.kork-bg');
    if (this.pending && !this.pending.steps) this.guard3d(() => this.enter3d()); // Bühne steht schon
    // Display-Schrift fürs Schild, die Etiketten und die Bombe: fehlte sie eben noch, nach dem Laden
    // einmal neu vormalen (sonst nicht – die Kulisse ist teuer)
    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(() => {
        if (!this.bgCanvas?.isConnected) return;
        resetSprites();
        if (this.view3d) return; // hatte die Schrift schon
        this.fx.texts.clear();
        this.warm = null;
        this.forgetSigns();
        this.paintStatic();
      });
    }
    this.buildHead();
  }

  /** Kulisse (deckend) und Flaschen-Sprites einmal vormalen. */
  paintStatic() {
    this.painted = true;
    if (this.bgCanvas.width !== W) Object.assign(this.bgCanvas, { width: W, height: CH });
    const bg = this.bgCanvas.getContext('2d', { alpha: false });
    bg.setTransform(1, 0, 0, 1, 0, SCENE_TOP);
    paintScene(bg, { season: this.season, top: SCENE_TOP });
    sprites();
    this.bottleImg = Object.fromEntries(this.ctx.players.map((p) => [p.id, bottleSprite(p.color, p.name)]));
  }

  /** Fertig gemalte Schilder vergessen (Wechsel zwischen 2D und 3D, Schrift nachgeladen). */
  forgetSigns() {
    for (const s of this.signs) Object.assign(s, { spr: null, tag: null, mark: '', text: '' });
  }

  /** Zustand der Schilder über den Flaschen auf den Stand bringen; malt nur, was sich geändert hat. */
  updateSigns(t, calm, k) {
    const lead = this.leaderId();
    this.blocked.length = 0;
    for (const [i, b] of this.logic.bottles.entries()) {
      const s = this.signs[i];
      const mark = b.away ? 'off' : b.id === lead ? 'crown' : 'plain';
      if (this.view3d) s.tag = this.view3d.nameTag(i, mark, b.x);
      else if (s.mark !== mark || s.k !== k || !s.tag) s.tag = this.tags.get(this.byId[b.id].name, this.byId[b.id].color, k, { marks: mark === 'plain' ? [] : [mark], size: 32 });
      s.mark = mark;
      s.k = k;
      s.name.y = TAG_Y - s.tag.ay / 2;
      s.name.w = s.tag.w;
      s.name.h = s.tag.ay;
      this.blocked.push(s.name);
      // Ladehemmung als rotes Schild (lesbar vor jedem Ballon), Kombo als Text in Gold
      const jam = b.jam > 0;
      const text = jam ? -1 : b.combo >= 3 && !b.away ? b.combo : 0;
      if (s.text !== text) {
        s.text = text;
        s.spr = !text ? null : jam ? this.fx.textSprite(JAM_TEXT, PAPER, 30, MINUS) : this.fx.textSprite(TEXTS.combo(text), GOLD, COMBO_SIGN);
      }
      if (!s.spr) continue;
      s.y = TAG_Y - 82 - (jam && !calm ? Math.sin(t * 12) * 4 : 0);
      s.extra.w = s.spr.w;
      s.extra.h = s.spr.h + 8;
      this.blocked.push(s.extra);
    }
  }

  draw(dt, t) {
    const eco = document.body.classList.contains('eco');
    const calm = eco || this.reduce;
    this.fx.eco = eco;
    this.fx.calm = calm;
    if (this.view3d) {
      const wanted = qualityFor(perf);
      if (!wanted) perf.pause(); // Sparmodus an oder Automatik hat abgestuft: 2D, sobald es ruhig ist
      if (!wanted && this.quiet) this.drop3d();
      else {
        this.guard3d(() => this.draw3d(dt, t, calm));
        if (this.view3d) return;
        dt = 0; // Kontext weg: dieses Bild gleich in 2D nachholen
      }
    }
    this.draw2d(dt, t, eco, calm);
  }

  draw3d(dt, t, calm) {
    const v = this.view3d;
    this.updateSigns(t, calm, 1);
    this.fx.blocked = this.blocked;
    this.fx.bits.max = v.quality.bits;
    if (!this.state3d) this.state3d = { logic: this.logic, looks: this.looks, fx: this.fx, signs: this.signs, t: 0, calm: false };
    this.state3d.t = t;
    this.state3d.calm = calm;
    this.fx.tick(dt);
    v.draw(this.state3d, dt, this.quiet);
  }

  draw2d(dt, t, eco, calm) {
    if (!this.painted && this.bgCanvas) this.paintStatic();
    const k = perf.resolution();
    const g = sizeCanvas(this.fgCanvas, W, CH, k, this.fg); // Auflösung nach Anzeige/Grafik-Stufe
    g.translate(0, SCENE_TOP); // gezeichnet wird in Spielfeld-Koordinaten (1920×900, y = 0 unter der Kulisse)
    g.clearRect(0, -SCENE_TOP, W, CH);
    if (this.stage === 'ready' && !this.pending && !this.surface) this.warmUp(g); // im Countdown ist Zeit dafür
    // Bildschirmwackeln bei Böllern (nur Vordergrund, per transform; Deko-Zufall, nie Math.random)
    const sh = calm || !dt ? 0 : this.fx.shake;
    this.fgCanvas.style.transform = sh > 0 ? `translate(${(decoRandom() - 0.5) * 18 * sh}px, ${(decoRandom() - 0.5) * 18 * sh}px)` : '';
    if (!eco) this.sky?.draw(g, dt, this.fx.bits.list.length);
    for (const tr of this.logic.trays) drawTray(g, tr);
    for (const tg of this.logic.targets) drawTarget(g, tg, t);
    this.updateSigns(t, calm, k);
    for (const [i, b] of this.logic.bottles.entries()) {
      const s = this.signs[i];
      drawBottle(g, b, this.bottleImg[b.id], this.byId[b.id].color, t, { reloadMax: RELOAD, calm });
      // Namensschild über der Flasche (gleiches Papierschild wie in den anderen Action-Spielen)
      drawNameTag(g, s.tag, b.x, TAG_Y, b.away ? 0.55 : 1);
      if (s.spr) g.drawImage(s.spr.c, b.x - s.spr.w / 2, s.y - s.spr.h / 2, s.spr.w, s.spr.h);
    }
    drawCounterFront(g);
    // Korken vor Flaschen und Schildern: scharf und mit Schweif dahinter
    for (const c of this.logic.corks) drawCork(g, c, this.byId[c.owner]?.color, this.looks.get(c));
    this.fx.blocked = this.blocked; // neue Einblendungen weichen diesen Schildern aus
    this.fx.draw(g, dt);
  }

  /** Alle Einblendungen im Countdown vormalen: Entstünden sie erst beim Treffer, stockte das Bild. */
  warmUp(g) {
    if (!this.warm) this.warm = this.fx.warm(g, this.ctx.players.map((p) => p.color));
    this.warm.next();
  }

  /** Spieler mit alleiniger Führung (nicht solo, mindestens ein Punkt) – bekommt die Krone. */
  leaderId() {
    return this.solo ? null : this.logic.leader();
  }

  seats(gain = {}) {
    const leadId = this.leaderId();
    return this.ctx.players.map((p) => ({
      id: p.id,
      score: this.logic.byId[p.id]?.score ?? 0,
      lead: p.id === leadId,
      off: !this.ctx.isConnected(p.id),
      gain: gain[p.id] ?? null,
    }));
  }

  bestHtml() {
    return this.solo ? `<span class="kork-best">${icon('trophy')}Rekord <b>${Math.max(this.best, this.newBest ?? 0)}</b></span>` : '';
  }

  /** Gemeinsame Kopfleiste (web/tv/stage.js) einmal anlegen; danach nur Plätze/Zeit anfassen. */
  buildHead() {
    this.head = new StageHead(this.root.querySelector('.stage-head'), this.ctx.players);
    this.head.ref.time.classList.add('kork-timer'); // Uhr fürs Spiel (Tests lesen die Sekunden hier)
    this.head.setTime(this.logic.duration * 1000, this.logic.duration * 1000, { keep: true });
    this.updateHead();
  }

  updateHead() {
    const gain = this.gains ?? {};
    this.gains = null;
    if (!this.head) return;
    this.head.setSeats(this.seats(gain));
    this.head.setExtra(this.bestHtml());
  }

  renderHead() {
    this.updateHead();
  }

  tickCapsule() {
    this.head?.setTime(this.logic.left * 1000, this.logic.duration * 1000, { keep: true });
  }

  /**
   * Große Ansage auf Papier: Countdown-Ziffern, „Knall!“, Schluss-Sprint, Zeit um, Rekord.
   * Verschwindet über die Spieluhr (bei Pause bleibt sie stehen).
   */
  call(text, kind = '', sub = '') {
    for (const el of [...this.refs.banners.children]) if (kind === 'count' || kind === 'go') el.remove();
    const b = document.createElement('div');
    b.className = `kork-call paper ink ${kind}`;
    b.innerHTML = `<span class="display">${esc(text)}</span>${sub ? `<span class="hand">${esc(sub)}</span>` : ''}`;
    this.refs.banners.appendChild(b);
    this.ctx.after(kind === 'count' ? 950 : 1900, () => b.remove());
  }
}
