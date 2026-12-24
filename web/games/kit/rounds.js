// Gerüst für Rundenspiele: Frage auf dem TV → alle antworten am Handy → Auflösung → nächste Runde.
//
// Ein Spiel erbt von RoundGame und implementiert:
//   buildRounds()          → Array von Runden-Objekten (beliebige Form)
//   promptHtml(round)      → HTML für die Frage auf dem TV
//   inputView(round, id)   → Handy-Ansicht zum Antworten, z. B.
//                            { view: 'kit.choice', prompt, choices: [{value,label}] }
//                            { view: 'kit.number', prompt, unit }
//                            { view: 'kit.text', prompt, placeholder, multi }
//   checkAnswer?(round, id, value) → { ok: bool, final: bool, feedback?: string }
//                            (Standard: jede Antwort ist endgültig)
//   score(round, answers)  → { gains: {id: punkte}, html: Auflösung für TV,
//                              lines?: {id: text fürs Handy} }
//       answers: { id: { value, at (ms seit Fragebeginn), ok } }
//
// Das Gerüst kümmert sich um Zeitlimit, „alle haben geantwortet“, Überspringen, Pause,
// Abwesende, Punktestand, Handy-Synchronisation und das Spielende.
//
// Inszenierung der Auflösung (alles nur CSS-Transform/Opacity, schont schwache TV-Boxen):
//   - Zeilen aus resultRow() in einer .rr-list erscheinen gestaffelt von unten nach oben
//     (Start über style="--rr-base:1.2s" an der Liste verschiebbar, siehe revealRows()).
//   - Die besten Zeilen der Runde (höchster Gewinn > 0) werden automatisch hervorgehoben.
//   - Elemente mit data-count-to zählen hoch (data-count-delay in ms, data-count-dec, data-count-year).
//   - Elemente mit data-gain-for="<id>" schicken ihre Punkte beim Verbuchen als „fliegende Punkte“
//     in die Anzeigetafel oben, die dann hochzählt und sich neu sortiert.
//   - Mit revealDelayMs werden die Punkte erst nach der Animation verbucht (Handys warten so lange).
//   - score() darf cues liefern: [[ms, 'klang' | () => …, …args], …] – Töne und kleine Umbauten im Takt der Animation.
//     In ruhiger Darstellung (calm()) entfallen sie, da steht gleich das Endbild.
//   - cfg.staged: Überspringen während der Animation zeigt erst das Endbild samt Punkten, erneut gedrückt geht es weiter.
//     Wird dieselbe Frage oder Auflösung neu aufgebaut, steht gleich das Endbild da (settle()).
//
// Nachzügler-Bremse: Sind ab drei Aktiven (verbunden, nicht aussetzend) alle bis auf einen fertig,
// schrumpft die Restzeit auf höchstens finishMs(round) (Standard 20 s, cfg.finishMs; 0 = aus); ein Hinweis
// am TV sagt in einer eigenen, freigehaltenen Zeile über der Rampe, auf wen noch gewartet wird (hurryText,
// höchstens zwei Zeilen). Er bleibt stehen, solange genau einer offen ist, und verschwindet, sobald wieder zwei
// offen sind, die Runde schließt oder die Bremse zurückgenommen wird. Sind danach wieder zwei oder mehr offen (z. B. jemand ist nach
// kurzem Funkloch zurück), gilt wieder die ursprüngliche Frist – nie mehr als die. Punkte ändert das Gerüst nicht.
//
// Optionale Haken fürs Aussehen:
//   sceneHtml()            → statische Kulisse (randlos, 1920 × 992 unter Frage/Auflösung/Rampe), einmal gebaut
//   statusMark(id)         → eigener Zwischenstand auf der Rampe, solange jemand noch antwortet
//   revealMood(id)         → Gesicht in der Auflösung (Standard: faceMood nach Punkten), siehe unten
//   revealMark(id)         → eigene Zeile auf der Rampe in der Auflösung (statt „+3 Punkte“), z. B. „tippt 2“
//
// Stimmungen der Avatare: Auf der Rampe schaut „dran“, wer noch überlegt. In der Auflösung bleiben alle Gesichter normal, bis
// die Punkte verbucht sind (applyGains) – vorher verriete ein Gesicht das Ergebnis. Dann jubelt, wer punktet, und verzieht das
// Gesicht, wer danebenlag. Avatare in der Auflösung wechseln mit, wenn sie in einem Element mit data-mood-for="<id>" stecken;
// was ohnehin erst mit seinen Punkten erscheint (resultRow), trägt die Stimmung von Anfang an. cfg.moods = false schaltet
// alles ab (Hand aufs Herz: Die Antworten bleiben anonym). cfg.moodHats: Hüte, mit denen die Auflösung Gesichter zeigt.
//
// Bühnenaufteilung (web/tv/stage.js, Phasentabelle): cfg.revealLayout = 'cards' gibt in der Auflösung die Rampe
// frei, wenn die Auflösung für jede Person eine vollständige Karte zeigt (Antwort, Gewinn, Auszeichnung). Die Rampe
// bleibt trotzdem, solange jemand getrennt ist oder aussetzt (das steht nur dort). Jede andere Phase und jedes neue
// Spiel nutzt die Standardaufteilung. Derzeit schaltet nur Flunkerfakten die Variante ein.
import { badge } from '../../shared/art.js';
import { plural } from './plural.js';
import { markUsed } from '../../core/used-store.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml, setAvatarMood, warmAvatars } from '../../tv/avatar.js';
import { icon } from '../../shared/icons.js';
import { calm } from './scraps.js';
import { stageHeadHtml, StageHead, countUp, restart, stageLayout } from '../../tv/stage.js';

const INTRO_MS = 2600;
const ALL_IN_DELAY = 900;
/** Nachzügler-Bremse: so viel Restzeit bleibt dem Letzten höchstens (überschreibbar je Spiel/Phase). */
export const FINISH_MS = 20_000;
/** Ab so vielen Aktiven greift die Bremse – zu zweit wäre es Druck vom einzigen Gegner. */
export const FINISH_MIN_PLAYERS = 3;
const FLY_MS = 850; // Flugzeit der Punkte zur Anzeigetafel
/** Takt der gestaffelten Ergebniszeilen (s) – auch für revealRows(). */
export const ROW_STEP = 0.22;

export class RoundGame {
  /**
   * @param {object} ctx  GameShell-Kontext
   * @param {{title:string, icon:string, answerMs:number, revealMs?:number, introMs?:number, finishMs?:number, className?:string, moods?:boolean, moodHats?:string[]}} cfg
   */
  constructor(ctx, cfg) {
    this.ctx = ctx;
    this.cfg = { revealMs: 7000, introMs: INTRO_MS, finishMs: FINISH_MS, moods: true, moodHats: [], ...cfg };
    this.players = ctx.players;
    this.byId = Object.fromEntries(ctx.players.map((p) => [p.id, p]));
    this.scores = Object.fromEntries(ctx.players.map((p) => [p.id, 0]));
    this.index = -1;
    this.phase = 'intro';
    this.answers = {};
    this.result = null;
    this.timers = [];
  }

  // ---- Lebenszyklus (GameShell) ----
  start() {
    this.rounds = this.buildRounds();
    this.buildDom();
    if (this.cfg.moods) warmAvatars(this.players, [...['dran', 'jubel', 'autsch'].map((mood) => ({ mood })), ...this.cfg.moodHats.map((hat) => ({ mood: 'jubel', hat }))]);
    this.ctx.every(250, () => this.tick());
    this.next();
  }

  destroy() {}

  hasPlayer(id) {
    return id in this.scores;
  }

  get round() {
    return this.rounds[this.index];
  }

  /** Beschriftung „Runde 3 / 8“ (überschreibbar, z. B. „Figur 2 / 4“). */
  roundLabel() {
    return `Runde ${Math.min(this.index + 1, this.rounds.length)} / ${this.rounds.length}`;
  }

  /** Große Überschrift der Runden-Einleitung (überschreibbar). */
  introTitle() {
    return `Runde ${this.index + 1}`;
  }

  /** Symbol über der Runden-Einleitung (überschreibbar, '' = keins). */
  introIcon() {
    return badge(this.gameId);
  }

  /** Spiel-ID fürs Emblem (cfg.id, sonst cfg.className – bei allen Rundenspielen = Spiel-ID). */
  get gameId() {
    return this.cfg.id ?? this.cfg.className ?? '';
  }

  /** Fortschrittspunkte unter der Einleitung (überschreibbar, '' = keine). */
  introPips() {
    const n = this.rounds.length;
    if (n < 2 || n > 16) return '';
    return `<div class="ri-pips">${this.rounds.map((_, i) => `<i class="${i < this.index ? 'past' : i === this.index ? 'now' : ''}"></i>`).join('')}</div>`;
  }

  onSkip() {
    // Doppeltipp der Spielleitung soll nicht zwei Schritte auf einmal überspringen
    const t = Date.now();
    if (t - (this.lastSkip ?? 0) < 700) return;
    this.lastSkip = t;
    if (this.phase === 'intro') {
      this.clearTimers();
      return this.openAnswers();
    }
    if (this.phase === 'answer' || this.phase === 'closing') this.reveal();
    else if (this.phase === 'reveal') {
      if (this.cfg.staged && !this.revealed && Object.keys(this.answers).length) this.finishReveal();
      else this.next();
    }
  }

  /** Laufende Auflösung abkürzen: Endbild und Punkte sofort, danach die normale Lesezeit. */
  finishReveal() {
    this.clearTimers();
    this.settle();
    this.applyGains();
    this.later(this.cfg.revealMs, () => this.next());
  }

  /** Alle einmaligen Animationen der Bühne ans Ende setzen (Dauerbewegungen laufen weiter). */
  settle() {
    for (const a of this.refs?.root.getAnimations?.({ subtree: true }) ?? []) {
      if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
    }
  }

  onPlayerLeft() {
    if (this.phase === 'answer') this.checkAllIn();
    this.renderStatus();
    this.syncWaiting(); // Warte-Karten: wer weg ist, zählt nicht mehr als „tippt noch“
  }

  onPlayerReturned(id) {
    // Runde wurde geschlossen, weil nur noch die anderen online waren – wer zurückkommt, darf noch antworten
    if (this.phase === 'closing' && !this.isDone(id)) {
      this.clearTimers();
      this.phase = 'answer';
      this.render();
    }
    if (this.phase === 'answer') this.relaxHurry(); // Bremse zurücknehmen, wenn wieder mehrere offen sind
    this.renderStatus();
    this.syncPlayer(id);
    this.syncWaiting(id); // Warte-Karten der anderen: wer zurück ist, tippt wieder mit
  }

  onResume() {
    this.renderStatus();
  }

  // ---- Ablauf ----
  clearTimers() {
    for (const cancel of this.timers) cancel();
    this.timers = [];
  }

  later(ms, fn) {
    this.timers.push(this.ctx.after(ms, fn));
  }

  next() {
    this.clearTimers();
    if (this.phase === 'reveal') this.applyGains(); // übersprungen, bevor die Punkte verbucht waren
    this.index++;
    if (this.index >= this.rounds.length) return this.end();
    // Heute Abend gespielt → in der nächsten Partie erst einmal nicht wieder
    if (this.cfg.usedKey) markUsed(this.cfg.used ?? this.cfg.title, [this.cfg.usedKey(this.round)]);
    this.answers = {};
    this.result = null;
    this.phase = 'intro';
    this.render();
    this.syncEveryone();
    this.ctx.sound.bigTick();
    this.later(this.cfg.introMs, () => this.openAnswers());
  }

  openAnswers() {
    this.phase = 'answer';
    this.startedAt = this.ctx.now();
    this.deadline = this.startedAt + this.answerMs(this.round);
    this.hurry = null; // Nachzügler-Bremse: { from: Frist davor, to: gekürzte Frist } – relaxHurry() stellt zurück
    this.render();
    this.syncEveryone();
  }

  /** Antwortzeit pro Runde (überschreibbar). */
  answerMs() {
    return this.cfg.answerMs;
  }

  /** Nachzügler-Bremse: Restzeit für den Letzten (ms; 0 = keine Bremse). Überschreibbar je Phase. */
  finishMs() {
    return this.cfg.finishMs;
  }

  tick() {
    if (this.phase !== 'answer') return;
    const left = this.deadline - this.ctx.now();
    this.renderTimer(left);
    if (left <= 0) this.reveal();
    else if (left < 10_000 && !this.tense) {
      this.tense = true;
      this.ctx.sound.tension?.(true); // Spannungsmusik für die letzten 10 Sekunden
    }
    if (left > 0 && left < 5500 && Math.ceil(left / 1000) !== this.lastTickSec) {
      this.lastTickSec = Math.ceil(left / 1000);
      this.ctx.sound.tick();
    }
  }

  /** Auszeichnungen fürs Spielende (überschreibbar): [{id, icon, title, text}] */
  highlights() {
    return [];
  }

  onMessage(id, msg) {
    if (!this.hasPlayer(id)) return; // Zuschauer:innen / Fremde spielen nicht mit
    if (msg.action !== 'answer' || this.phase !== 'answer' || msg.round !== this.index) return;
    if (this.answers[id]?.final) return;
    const value = msg.value;
    const check = this.checkAnswer ? this.checkAnswer(this.round, id, value) : { ok: true, final: true };
    if (!check) return;
    const prev = this.answers[id];
    this.answers[id] = { value, at: this.ctx.now() - this.startedAt, ok: check.ok, final: check.final, tries: (prev?.tries ?? 0) + 1 };
    if (check.final) this.ctx.sound.ding();
    else this.ctx.sound.wrong();
    this.renderStatus();
    if (check.final) this.syncPlayer(id);
    if (check.final) this.syncWaiting(id); // Warte-Karten der anderen zeigen, wer jetzt fertig ist
    if (!check.final) this.ctx.send(id, { type: 'event', kind: 'feedback', text: check.feedback ?? 'Leider nicht.', seq: msg.seq });
    this.checkAllIn();
  }

  /** Ist jemand mit dieser Runde fertig? (Standard: endgültige Antwort; Spiele können ergänzen, z. B. „zählt diese Runde nicht“) */
  isDone(id) {
    return !!this.answers[id]?.final;
  }

  checkAllIn() {
    const online = this.players.filter((p) => this.ctx.isConnected(p.id));
    if (!online.length) return;
    if (online.every((p) => this.isDone(p.id))) {
      this.phase = 'closing';
      if (this.refs) this.refs.root.dataset.phase = 'closing';
      this.later(ALL_IN_DELAY, () => this.reveal());
      return;
    }
    this.hurryLast(online);
  }

  /**
   * Nachzügler-Bremse: Fehlt ab drei Aktiven nur noch einer, bleibt ihm höchstens finishMs().
   * Gekürzt wird nur, nie über die ursprüngliche Frist verlängert; relaxHurry() nimmt die Kürzung zurück.
   * @param {{id:string}[]} online  Aktive (verbunden, nicht aussetzend)
   */
  hurryLast(online) {
    if (this.phase !== 'answer' || online.length < FINISH_MIN_PLAYERS) return;
    const open = online.filter((p) => !this.isDone(p.id));
    if (open.length !== 1) return;
    const ms = Number(this.finishMs(this.round)) || 0;
    if (ms <= 0) return;
    const capped = this.ctx.now() + ms;
    if (!(this.deadline > capped)) return;
    this.hurry = { from: this.hurry?.to === this.deadline ? this.hurry.from : this.deadline, to: capped, ms };
    this.deadline = capped;
    this.renderTimer(this.deadline - this.ctx.now());
    this.syncPlayer(open[0].id); // Handy des Letzten: Uhr springt auf die verkürzte Zeit (Eingabe bleibt stehen)
    // Sonst springt die Uhr ohne Erklärung (z. B. 55 → 20): sagen, auf wen gewartet wird (eigene Zeile, kein Toast)
    this.renderHurry();
  }

  /**
   * Hinweis zur Nachzügler-Bremse (HTML, Name escapt) oder '' – nur in der Antwortphase, solange die Bremse gilt und
   * genau eine aktive Person offen ist.
   */
  hurryText() {
    if (this.phase !== 'answer' || !this.hurry) return '';
    const open = this.players.filter((p) => this.ctx.isConnected(p.id) && !this.isDone(p.id));
    if (open.length !== 1) return '';
    return `Nur noch <b>${this.name(open[0].id)}</b> fehlt – Zeit auf ${Math.round((this.hurry.ms ?? this.finishMs(this.round)) / 1000)} Sekunden verkürzt`;
  }

  /** Reservierte Hinweiszeile über der Rampe füllen bzw. leeren (bleibt im Layout, nichts rutscht). */
  renderHurry() {
    const el = this.refs?.hurry;
    if (!el) return;
    const html = this.hurryText();
    if (el.dataset.v === html) return;
    el.dataset.v = html;
    el.innerHTML = html;
    el.classList.toggle('on', !!html);
  }

  /**
   * Bremse zurücknehmen: Sind wieder zwei oder mehr Aktive offen (jemand ist nach einem Funkloch oder vom
   * Aussetzen zurück), gilt wieder die ursprüngliche Frist – nie mehr als die. Sonst träfe ein kurzer
   * Verbindungsverlust des einen den anderen Offenen dauerhaft.
   */
  relaxHurry() {
    // Nur die eigene Kürzung zurücknehmen: Hat das Spiel die Frist seitdem selbst geändert (Knall, erste
    // richtige Lösung …), bleibt es dabei
    const h = this.hurry;
    if (this.phase !== 'answer' || !h || this.deadline !== h.to || !(h.from > h.to)) return;
    const open = this.players.filter((p) => this.ctx.isConnected(p.id) && !this.isDone(p.id));
    if (open.length < 2) return;
    this.hurry = null;
    this.deadline = h.from;
    this.renderTimer(this.deadline - this.ctx.now());
    for (const p of open) this.syncPlayer(p.id); // Uhren der Offenen wieder auf die volle Restzeit
    this.renderHurry();
  }

  reveal() {
    if (this.phase === 'reveal') return;
    this.clearTimers();
    this.phase = 'reveal';
    if (this.tense) this.ctx.sound.tension?.(false);
    this.tense = false;
    const res = this.score(this.round, this.answers) || { gains: {} };
    this.result = res;
    this.pendingGains = res.gains || {};
    this.revealed = false;
    this.render();
    // Animierte Auflösungen (revealDelayMs): Punkte, Ton und Handys erst danach – sonst verrät
    // das Handy das Ergebnis, bevor der TV es zeigt.
    const delay = Math.max(0, res.revealDelayMs ?? 0);
    if (!calm()) {
      for (const [at, what, ...args] of res.cues ?? []) this.later(at, () => (typeof what === 'function' ? what() : this.ctx.sound[what]?.(...args)));
    }
    if (delay) {
      this.syncEveryone();
      this.later(delay, () => this.applyGains());
    } else this.applyGains();
    this.later(delay + this.cfg.revealMs, () => this.next());
  }

  applyGains() {
    if (this.revealed) return;
    this.revealed = true;
    const gains = this.pendingGains ?? {};
    this.pendingGains = null;
    const before = { ...this.scores };
    for (const [id, pts] of Object.entries(gains)) if (id in this.scores) this.scores[id] += pts;
    if (Object.values(gains).some((g) => g > 0)) this.ctx.sound.sunk();
    else this.ctx.sound.wrong();
    this.renderStatus(); // Punktebank: Münzen auf der Rampe
    this.showMoods();
    const flew = this.flyPoints(gains);
    if (flew) this.ctx.after(FLY_MS - 120, () => this.renderScores(before));
    else this.renderScores(before);
    this.syncEveryone();
  }

  // ---- Stimmungen ----
  /** Gesichter in der Auflösung nach den verbuchten Punkten. */
  showMoods() {
    for (const el of this.refs.main.querySelectorAll('[data-mood-for]')) setAvatarMood(el, this.byId[el.dataset.moodFor], this.moodOf(el.dataset.moodFor));
  }

  /** Gesicht zu einem Rundengewinn: Punkte → Jubel, getippt und leer ausgegangen → autsch, nicht mitgemacht → normal. */
  faceMood(id, gain) {
    if (!this.cfg.moods) return 'normal';
    if (gain > 0) return 'jubel';
    return gain < 0 || this.answers[id] ? 'autsch' : 'normal';
  }

  /** Gesicht in der Auflösung (überschreibbar) – gefragt erst, wenn die Punkte verbucht sind. */
  revealMood(id) {
    return this.faceMood(id, Number(this.result?.gains?.[id]) || 0);
  }

  /** Gesicht eines Platzes jetzt gerade. */
  moodOf(id) {
    if (!this.cfg.moods) return 'normal';
    if (this.phase === 'answer' && !this.isDone(id) && this.ctx.isConnected(id)) return 'dran';
    return this.phase === 'reveal' && this.revealed ? this.revealMood(id) : 'normal';
  }

  end() {
    this.phase = 'done';
    const sorted = [...this.players].sort((a, b) => this.scores[b.id] - this.scores[a.id]);
    let place = 0;
    let lastScore = null;
    const ranking = sorted.map((p, i) => {
      if (this.scores[p.id] !== lastScore) place = i + 1;
      lastScore = this.scores[p.id];
      return { id: p.id, place, scoreLabel: plural(this.scores[p.id], 'Punkt', 'Punkte'), score: this.scores[p.id] }; // score: für Rekorde (Ruhmeshalle)
    });
    this.ctx.finish(ranking, this.highlights?.() ?? []);
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  /** Handys, die schon abgegeben haben, sehen in der Warte-Karte, auf wen noch gewartet wird. */
  syncWaiting(except) {
    if (this.phase !== 'answer' && this.phase !== 'closing') return;
    for (const p of this.players) if (p.id !== except && this.answers[p.id]?.final && this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  /** Wer ist fertig, wer tippt noch (Handy-Warte-Karte). Getrennte Plätze zählen nicht. */
  waitingList() {
    return this.players.filter((p) => this.ctx.isConnected(p.id)).map((p) => ({ id: p.id, name: p.name, color: p.color, done: this.isDone(p.id) }));
  }

  syncPlayer(id) {
    const base = { type: 'view', round: this.index, rounds: this.rounds.length, label: this.roundLabel(), score: this.scores[id], theme: this.cfg.className ?? null, game: this.cfg.title ?? null };
    const left = Math.max(0, (this.deadline ?? 0) - this.ctx.now());
    if (this.phase === 'intro') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'intro', title: this.roundLabel(), text: 'Schau auf den Fernseher!' });
    }
    if (this.phase === 'answer' && !this.answers[id]?.final) {
      const v = this.inputView(this.round, id);
      return this.ctx.send(id, { ...base, ...v, remaining: left, total: this.answerMs(this.round), tries: this.answers[id]?.tries ?? 0 });
    }
    if (this.phase === 'answer' || this.phase === 'closing') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'sent', title: 'Antwort ist drin', text: 'Auflösung kommt auf dem Fernseher', who: this.waitingList() });
    }
    if (this.phase === 'reveal' && !this.revealed) {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'reveal', title: 'Auflösung …', text: 'Schau auf den Fernseher!' });
    }
    if (this.phase === 'reveal') {
      const gained = this.result?.gains?.[id] ?? 0;
      return this.ctx.send(id, {
        ...base,
        view: 'kit.result',
        gained,
        text: this.result?.lines?.[id] ?? '',
      });
    }
  }

  // ---- TV ----
  // Bühne (web/tv/stage.js): Kopfleiste 88 px mit Emblem, Runden-Punkten, Zeit-Kapsel und festen
  // Spielerplätzen; darunter die randlose Bühne (.rounds-main, Kulisse je Spiel) und unten die
  // Spielerrampe (.rounds-status, vier feste Plätze: wartet / abgegeben / Sonderschild / offline,
  // in der Auflösung Punktebank mit Münze je Platz). Spiele liefern nur Frage und Auflösung.
  buildDom() {
    const scene = this.sceneHtml?.() ?? '';
    this.ctx.stage.innerHTML = `
      ${stageHeadHtml({ gameId: this.gameId, title: this.cfg.title, players: this.players })}
      <div class="rounds ${this.cfg.className ?? ''}${scene ? ' has-scene' : ''}" data-ref="root">
        ${scene ? `<div class="rounds-scene" aria-hidden="true">${scene}</div>` : ''}
        <div class="rounds-main" data-ref="main"></div>
        <div class="rounds-foot">
          <div class="rounds-hurry" data-ref="hurry" role="status"></div>
          <div class="rounds-status" data-ref="status"></div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
    this.refs.head = this.ctx.stage.querySelector('.stage-head');
    this._head = null;
    this.refs.scores = this.head.ref.scores;
  }

  /** Kopfleiste (web/tv/stage.js) – entsteht beim ersten Zugriff aus refs.head (auch ohne echtes DOM in Tests). */
  get head() {
    return (this._head ?? (this._head = new StageHead(this.refs.head, this.players, { moods: this.cfg.moods })));
  }

  render() {
    const r = this.refs;
    this.head.setRound(this.roundLabel());
    r.root.dataset.phase = this.phase;
    this.renderScores();
    if (this.phase === 'intro') {
      const icon = this.introIcon();
      r.main.innerHTML = `<div class="rounds-intro">${icon ? `<div class="ri-icon"><span>${icon}</span></div>` : ''}<div class="n">${esc(this.introTitle())}</div>${this.introPips()}${this.introHtml ? this.introHtml(this.round) : ''}</div>`;
    } else if (this.phase === 'reveal') {
      r.main.innerHTML = `<div class="rounds-reveal">${this.result?.html ?? ''}</div>`;
      this.decorateReveal(r.main);
      if (this.cfg.staged && this.shown === this.result) {
        this.settle();
        if (this.revealed) this.showMoods();
      }
      this.shown = this.result;
    } else {
      r.main.innerHTML = `<div class="rounds-prompt">${this.promptHtml(this.round)}</div>`;
      if (this.cfg.staged && this.shown === this.round) this.settle();
      this.shown = this.round;
    }
    if (this.phase === 'answer') this.renderTimer(this.deadline - this.ctx.now());
    else this.head.setTime(null);
    this.renderStatus();
  }

  /**
   * Bühnenaufteilung dieser Phase (web/tv/stage.js stageLayout). Auflösung mit cfg.revealLayout 'cards': Rampe frei –
   * außer jemand ist getrennt oder setzt aus (diesen Status zeigt nur die Rampe). Sonst Standard.
   */
  applyLayout() {
    const root = this.refs?.root;
    if (!root) return;
    const cards = this.phase === 'reveal' && this.cfg.revealLayout === 'cards';
    const keepFoot = cards && this.players.some((p) => !this.ctx.isConnected(p.id));
    stageLayout(root, cards ? 'reveal-cards' : 'default', { keepFoot });
  }

  /** Feste Plätze in der Kopfleiste. before = Punktestand vorher → hochzählen, „+N“ zeigen. */
  renderScores(before = null) {
    this.head.setScores(this.scores, before);
  }

  /** Spielerrampe: vier feste Plätze. Einmal aufbauen, danach nur Zustände umschalten. */
  renderStatus() {
    if (!this.refs) return;
    this.applyLayout(); // Verbindung weg/zurück kann die Rampe in der Auflösung zurückholen bzw. freigeben
    this.renderHurry();
    const box = this.refs.status;
    const showTicks = this.phase === 'answer' || this.phase === 'closing';
    if (box.childElementCount !== this.players.length) {
      box.innerHTML = this.players
        .map((p) => `<div class="rs-player" data-id="${esc(p.id)}" style="--c:${esc(p.color)}"><span class="rs-av">${avatarHtml(p, 80)}<span class="rs-ok">${icon('check')}</span></span><span class="rs-txt"><span class="nm ${String(p.name).length > 9 ? 'long' : ''}">${esc(p.name)}</span><span class="rs-mark"></span></span><span class="rs-gain"></span></div>`)
        .join('');
    }
    const gains = this.phase === 'reveal' && this.revealed ? this.result?.gains ?? {} : null;
    this.players.forEach((p, i) => {
      const el = box.children[i];
      const a = this.answers[p.id];
      const online = this.ctx.isConnected(p.id);
      const sitout = !online && !!this.ctx.isAway?.(p.id); // setzt aus: wie getrennt, aber mit eigenem Zeichen
      const done = showTicks && !!a?.final;
      el.classList.toggle('off', !online);
      el.classList.toggle('sitout', sitout);
      this.head?.chip(p.id)?.classList.toggle('off', !online); // Kopfleiste: getrennt = blass wie auf der Rampe
      el.classList.toggle('done', done);
      setAvatarMood(el, p, this.moodOf(p.id));
      el.classList.toggle('waiting', showTicks && !a?.final && online);
      const custom = showTicks && !a?.final ? this.statusMark?.(p.id) : null; // Spiele dürfen eigene Zwischenstände zeigen
      let mark;
      if (showTicks) {
        mark = a?.final ? '<span class="tick">abgegeben</span>'
          : custom ?? (sitout ? `<span class="away sitout">${icon('pause2')} setzt aus</span>` : !online ? `<span class="away">${icon('offline')} Verbindung weg</span>`
            : a ? `<span class="tries">${a.tries}× daneben</span>` : '<span class="dots"><i></i><i></i><i></i></span><span class="think">überlegt</span>');
      } else if (sitout) mark = `<span class="away sitout">${icon('pause2')} setzt aus</span>`;
      else if (!online) mark = `<span class="away">${icon('offline')} Verbindung weg</span>`;
      else if (gains) {
        const g = Number(gains[p.id]) || 0;
        mark = this.revealMark?.(p.id) ?? (g > 0 ? `<span class="won">+${plural(g, 'Punkt', 'Punkte')}</span>` : g < 0 ? `<span class="lost">${String(g).replace('-', '−')} ${Math.abs(g) === 1 ? 'Punkt' : 'Punkte'}</span>` : '<span class="none">keine Punkte</span>');
      } else mark = `<span class="pts">${plural(this.scores[p.id] ?? 0, 'Punkt', 'Punkte').replace('-', '−')}</span>`;
      const m = el.querySelector('.rs-mark');
      if (m.dataset.v !== mark) {
        m.dataset.v = mark;
        m.innerHTML = mark;
        if (a && !a.final && showTicks) restartAnim(el, 'miss');
      }
      // Punktebank: Münze über dem Platz, solange die Auflösung steht
      const coin = el.querySelector('.rs-gain');
      let g = gains ? Number(gains[p.id]) || 0 : null;
      if (g === 0 && !online) g = null; // getrennt/aussetzend ohne Punkte: keine Null-Münze – „Verbindung weg“ bleibt lesbar
      const txt = g == null ? '' : g > 0 ? `+${g}` : String(g).replace('-', '−');
      if (coin.dataset.v !== txt) {
        coin.dataset.v = txt;
        coin.textContent = txt;
        coin.className = `rs-gain ${g == null ? '' : g > 0 ? 'show plus' : g < 0 ? 'show minus' : 'show zero'}`;
        el.classList.toggle('has-gain', g != null); // tv.css: Text weicht der Münze aus
      }
    });
  }

  renderTimer(left) {
    this.head.setTime(this.phase === 'answer' ? left : null, this.answerMs(this.round));
  }

  /** Auflösung inszenieren: beste Zeilen markieren (Krone), Zähler starten. */
  decorateReveal(main) {
    const rows = [...main.querySelectorAll('.rr[data-gain]')];
    const best = Math.max(0, ...rows.map((r) => Number(r.dataset.gain) || 0));
    if (best > 0) {
      for (const r of rows) {
        if (Number(r.dataset.gain) !== best) continue;
        r.classList.add('best');
        if (!r.querySelector('.rr-crown')) r.insertAdjacentHTML('afterbegin', `<span class="rr-crown">${icon('crown')}</span>`);
      }
    }
    for (const el of main.querySelectorAll('[data-count-to]')) {
      const to = Number(el.dataset.countTo);
      const fmt = el.dataset.countYear ? (v) => String(Math.round(v)) : (v) => v.toLocaleString('de-DE', { maximumFractionDigits: Number(el.dataset.countDec ?? 0) });
      // Jahreszahlen rollen nur die letzten Jahrhunderte hoch, alles andere ab 0
      const from = el.dataset.countYear ? Math.max(0, Math.round(to - Math.max(60, Math.abs(to) * 0.12))) : 0;
      el.textContent = fmt(from);
      this.ctx.after(Number(el.dataset.countDelay) || 0, () => countUp(el, from, to, Number(el.dataset.countMs) || 1100, fmt));
    }
  }

  /**
   * Punkte als Münzen zur Kopfleiste fliegen lassen – von dort, wo sie verdient wurden
   * ([data-gain-for] in der Auflösung). @returns {boolean} ob etwas fliegt
   */
  flyPoints(gains) {
    const stage = this.ctx.stage;
    if (this.phase !== 'reveal' || typeof stage.animate !== 'function') return false;
    const base = stage.getBoundingClientRect();
    const scale = base.width / (stage.offsetWidth || 1) || 1;
    // Nur Punkte, die sichtbar in der Auflösung verdient wurden, fliegen. Von der Rampe aus nicht: dort steht
    // schon die Münze über dem Platz, und der Flug quer über die Bühne verdeckte die Auflösung.
    const sources = [...this.refs.main.querySelectorAll('[data-gain-for]')].map((src) => ({ src, id: src.dataset.gainFor, pts: Number(src.dataset.gainPts ?? gains[src.dataset.gainFor] ?? 0) }));
    let flew = false;
    for (const { src, id, pts } of sources) {
      const chip = this.head.chip(id);
      if (pts <= 0 || !chip || !src) continue;
      const a = src.getBoundingClientRect();
      const b = chip.querySelector('.cs').getBoundingClientRect();
      if (!a.width) continue;
      const x0 = (a.left + a.width / 2 - base.left) / scale;
      const y0 = (a.top + a.height / 2 - base.top) / scale;
      const dx = (b.left + b.width / 2 - base.left) / scale - x0;
      const dy = (b.top + b.height / 2 - base.top) / scale - y0;
      const fly = document.createElement('div');
      fly.className = 'fly-pt';
      fly.textContent = `+${pts}`;
      fly.style.left = `${x0}px`;
      fly.style.top = `${y0}px`;
      stage.append(fly);
      const anim = fly.animate([
        { transform: 'translate(-50%, -50%) scale(1) rotate(-8deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.45}px), calc(-50% + ${dy * 0.45 - 40}px)) scale(1.1) rotate(6deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.45)`, opacity: 0.3 },
      ], { duration: FLY_MS, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
      anim.onfinish = () => fly.remove();
      setTimeout(() => fly.remove(), FLY_MS + 400); // falls onfinish nie kommt (Bildschirmwechsel)
      flew = true;
    }
    return flew;
  }

  // ---- Hilfen für Auflösungen ----
  name(id) {
    return esc(this.byId[id]?.name ?? '?');
  }

  dot(id) {
    return `<span class="dot" style="background:${this.byId[id]?.color}"></span>`;
  }

  /** Zeile „Avatar Name – Text – +Punkte“ für Auflösungslisten. */
  resultRow(id, text, gain) {
    const p = this.byId[id];
    const g = Number(gain) || 0;
    return `<div class="rr ${g > 0 ? 'win' : ''}" data-gain="${g}">${avatarHtml(p, 52, { mood: this.faceMood(id, g) })}<span class="nm ${String(p.name).length > 9 ? 'long' : ''}">${esc(p.name)}</span><span class="val">${text}</span><span class="gain" ${g > 0 ? `data-gain-for="${esc(id)}"` : ''}>${g > 0 ? `+${g}` : ''}</span></div>`;
  }

  /** Wie lange die gestaffelten Zeilen einer .rr-list brauchen (s), ab ihrem Start. */
  rowsDuration(n) {
    return Math.max(0, n - 1) * ROW_STEP + 0.5;
  }

  /** Lösung Wort für Wort aufsteigen lassen (textContent bleibt exakt der Text). */
  words(text, delay = 0) {
    return String(text).split(' ').map((w, i) => `<span class="wd" style="animation-delay:${(delay + i * 0.12).toFixed(2)}s">${esc(w)}</span>`).join(' ');
  }
}

export { countUp };

/** CSS-Animation per Klasse neu starten. */
const restartAnim = restart;
