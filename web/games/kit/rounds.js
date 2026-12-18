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
import { markUsed } from '../../core/used-store.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';

const INTRO_MS = 2600;
const ALL_IN_DELAY = 900;

export class RoundGame {
  /**
   * @param {object} ctx  GameShell-Kontext
   * @param {{title:string, icon:string, answerMs:number, revealMs?:number, introMs?:number, className?:string}} cfg
   */
  constructor(ctx, cfg) {
    this.ctx = ctx;
    this.cfg = { revealMs: 7000, introMs: INTRO_MS, ...cfg };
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
    else if (this.phase === 'reveal') this.next();
  }

  onPlayerLeft() {
    if (this.phase === 'answer') this.checkAllIn();
    this.renderStatus();
  }

  onPlayerReturned(id) {
    // Runde wurde geschlossen, weil nur noch die anderen online waren – wer zurückkommt, darf noch antworten
    if (this.phase === 'closing' && !this.answers[id]?.final) {
      this.clearTimers();
      this.phase = 'answer';
      this.render();
    }
    this.renderStatus();
    this.syncPlayer(id);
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
    this.render();
    this.syncEveryone();
  }

  /** Antwortzeit pro Runde (überschreibbar). */
  answerMs() {
    return this.cfg.answerMs;
  }

  tick() {
    if (this.phase !== 'answer') return;
    const left = this.deadline - this.ctx.now();
    this.renderTimer(left);
    if (left <= 0) this.reveal();
    else if (left < 5500 && Math.ceil(left / 1000) !== this.lastTickSec) {
      this.lastTickSec = Math.ceil(left / 1000);
      this.ctx.sound.tick();
    }
  }

  /** Auszeichnungen fürs Spielende (überschreibbar): [{id, icon, title, text}] */
  highlights() {
    return [];
  }

  onMessage(id, msg) {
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
    else this.ctx.send(id, { type: 'event', kind: 'feedback', text: check.feedback ?? 'Leider nicht.', seq: msg.seq });
    this.checkAllIn();
  }

  checkAllIn() {
    const online = this.players.filter((p) => this.ctx.isConnected(p.id));
    if (!online.length) return;
    if (online.every((p) => this.answers[p.id]?.final)) {
      this.phase = 'closing';
      this.later(ALL_IN_DELAY, () => this.reveal());
    }
  }

  reveal() {
    if (this.phase === 'reveal') return;
    this.clearTimers();
    this.phase = 'reveal';
    const res = this.score(this.round, this.answers) || { gains: {} };
    this.result = res;
    this.pendingGains = res.gains || {};
    this.revealed = false;
    this.render();
    // Animierte Auflösungen (revealDelayMs): Punkte, Ton und Handys erst danach – sonst verrät
    // das Handy das Ergebnis, bevor der TV es zeigt.
    const delay = Math.max(0, res.revealDelayMs ?? 0);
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
    for (const [id, pts] of Object.entries(gains)) if (id in this.scores) this.scores[id] += pts;
    if (Object.values(gains).some((g) => g > 0)) this.ctx.sound.sunk();
    else this.ctx.sound.wrong();
    this.renderScores();
    this.syncEveryone();
  }

  end() {
    this.phase = 'done';
    const sorted = [...this.players].sort((a, b) => this.scores[b.id] - this.scores[a.id]);
    let place = 0;
    let lastScore = null;
    const ranking = sorted.map((p, i) => {
      if (this.scores[p.id] !== lastScore) place = i + 1;
      lastScore = this.scores[p.id];
      return { id: p.id, place, scoreLabel: `${this.scores[p.id]} Punkte` };
    });
    this.ctx.finish(ranking, this.highlights?.() ?? []);
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const base = { type: 'view', round: this.index, rounds: this.rounds.length, label: this.roundLabel(), score: this.scores[id] };
    const left = Math.max(0, (this.deadline ?? 0) - this.ctx.now());
    if (this.phase === 'intro') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', emoji: this.cfg.icon, title: this.roundLabel(), text: 'Schau auf den Fernseher!' });
    }
    if (this.phase === 'answer' && !this.answers[id]?.final) {
      const v = this.inputView(this.round, id);
      return this.ctx.send(id, { ...base, ...v, remaining: left, total: this.answerMs(this.round), tries: this.answers[id]?.tries ?? 0 });
    }
    if (this.phase === 'answer' || this.phase === 'closing') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', emoji: '✅', title: 'Antwort ist drin', text: 'Warte auf die anderen …' });
    }
    if (this.phase === 'reveal' && !this.revealed) {
      return this.ctx.send(id, { ...base, view: 'kit.wait', emoji: '🥁', title: 'Auflösung …', text: 'Schau auf den Fernseher!' });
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
  buildDom() {
    this.ctx.stage.innerHTML = `
      <div class="game-head">
        <span class="title">${this.cfg.icon} ${esc(this.cfg.title)}</span>
        <span class="sub" data-ref="round"></span>
        <span class="right" data-ref="scores"></span>
      </div>
      <div class="rounds ${this.cfg.className ?? ''}">
        <div class="rounds-main panel" data-ref="main"></div>
        <div class="rounds-secs" data-ref="secs" hidden></div>
        <div class="rounds-foot">
          <div class="rounds-status" data-ref="status"></div>
          <div class="timer" data-ref="timer"><div></div></div>
        </div>
      </div>`;
    this.refs = {};
    this.ctx.stage.querySelectorAll('[data-ref]').forEach((n) => { this.refs[n.dataset.ref] = n; });
  }

  render() {
    const r = this.refs;
    r.round.textContent = this.roundLabel();
    this.renderScores();
    if (this.phase === 'intro') {
      r.main.innerHTML = `<div class="rounds-intro"><div class="n">${esc(this.introTitle())}</div>${this.introHtml ? this.introHtml(this.round) : ''}</div>`;
    } else if (this.phase === 'reveal') {
      r.main.innerHTML = `<div class="rounds-reveal">${this.result?.html ?? ''}</div>`;
    } else {
      r.main.innerHTML = `<div class="rounds-prompt">${this.promptHtml(this.round)}</div>`;
    }
    r.timer.hidden = this.phase !== 'answer' && this.phase !== 'closing';
    if (this.phase !== 'answer') r.secs.hidden = true;
    this.renderStatus();
  }

  renderScores() {
    this.refs.scores.innerHTML = [...this.players]
      .sort((a, b) => this.scores[b.id] - this.scores[a.id])
      .map((p) => `<span class="chip"><span class="dot" style="background:${p.color}"></span>${esc(p.name)} · <b>${this.scores[p.id]}</b></span>`)
      .join('');
  }

  renderStatus() {
    if (!this.refs) return;
    const showTicks = this.phase === 'answer' || this.phase === 'closing';
    this.refs.status.innerHTML = this.players
      .map((p) => {
        const a = this.answers[p.id];
        const off = !this.ctx.isConnected(p.id);
        const mark = !showTicks ? '' : a?.final ? '<span class="tick">✓</span>' : a ? `<span class="tries">${a.tries}×</span>` : '<span class="dots">…</span>';
        return `<span class="rs-player ${off ? 'off' : ''} ${a?.final ? 'done' : ''}">${avatarHtml(p, 56)}<span class="nm">${esc(p.name)}</span>${mark}</span>`;
      })
      .join('');
  }

  renderTimer(left) {
    const total = this.answerMs(this.round);
    const t = this.refs.timer;
    t.firstElementChild.style.width = `${Math.min(100, Math.max(0, (left / total) * 100))}%`;
    t.classList.toggle('low', left < 5000);
    const secs = this.refs.secs;
    const show = this.phase === 'answer' && left <= 10_000 && left > 0;
    secs.hidden = !show;
    if (show) secs.textContent = String(Math.ceil(left / 1000));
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
    return `<div class="rr ${gain > 0 ? 'win' : ''}">${avatarHtml(p, 52)}<span class="nm">${esc(p.name)}</span><span class="val">${text}</span><span class="gain">${gain > 0 ? `+${gain}` : ''}</span></div>`;
  }
}
