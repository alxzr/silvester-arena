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
import { plural } from './plural.js';
import { markUsed } from '../../core/used-store.js';
import { esc } from '../../tv/dom.js';
import { avatarHtml } from '../../tv/avatar.js';

const INTRO_MS = 2600;
const ALL_IN_DELAY = 900;
const FLY_MS = 850; // Flugzeit der Punkte zur Anzeigetafel
/** Takt der gestaffelten Ergebniszeilen (s) – auch für revealRows(). */
export const ROW_STEP = 0.22;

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

  /** Symbol über der Runden-Einleitung (überschreibbar, '' = keins). */
  introIcon() {
    return this.cfg.icon;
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
    else this.ctx.send(id, { type: 'event', kind: 'feedback', text: check.feedback ?? 'Leider nicht.', seq: msg.seq });
    this.checkAllIn();
  }

  checkAllIn() {
    const online = this.players.filter((p) => this.ctx.isConnected(p.id));
    if (!online.length) return;
    if (online.every((p) => this.answers[p.id]?.final)) {
      this.phase = 'closing';
      if (this.refs) this.refs.root.dataset.phase = 'closing';
      this.later(ALL_IN_DELAY, () => this.reveal());
    }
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
    const flew = this.flyPoints(gains);
    if (flew) this.ctx.after(FLY_MS - 120, () => this.renderScores(before));
    else this.renderScores(before);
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
      return { id: p.id, place, scoreLabel: plural(this.scores[p.id], 'Punkt', 'Punkte'), score: this.scores[p.id] }; // score: für Rekorde (Ruhmeshalle)
    });
    this.ctx.finish(ranking, this.highlights?.() ?? []);
  }

  // ---- Handys ----
  syncEveryone() {
    for (const p of this.players) if (this.ctx.isConnected(p.id)) this.syncPlayer(p.id);
  }

  syncPlayer(id) {
    const base = { type: 'view', round: this.index, rounds: this.rounds.length, label: this.roundLabel(), score: this.scores[id], theme: this.cfg.className ?? null };
    const left = Math.max(0, (this.deadline ?? 0) - this.ctx.now());
    if (this.phase === 'intro') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'intro', emoji: this.cfg.icon, title: this.roundLabel(), text: 'Schau auf den Fernseher!' });
    }
    if (this.phase === 'answer' && !this.answers[id]?.final) {
      const v = this.inputView(this.round, id);
      return this.ctx.send(id, { ...base, ...v, remaining: left, total: this.answerMs(this.round), tries: this.answers[id]?.tries ?? 0 });
    }
    if (this.phase === 'answer' || this.phase === 'closing') {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'sent', emoji: '✅', title: 'Antwort ist drin', text: 'Warte auf die anderen …' });
    }
    if (this.phase === 'reveal' && !this.revealed) {
      return this.ctx.send(id, { ...base, view: 'kit.wait', kind: 'reveal', emoji: '🥁', title: 'Auflösung …', text: 'Schau auf den Fernseher!' });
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
        <span class="right rounds-board" data-ref="scores"></span>
      </div>
      <div class="rounds ${this.cfg.className ?? ''}" data-ref="root">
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
    r.root.dataset.phase = this.phase;
    this.renderScores();
    if (this.phase === 'intro') {
      const icon = this.introIcon();
      r.main.innerHTML = `<div class="rounds-intro">${icon ? `<div class="ri-icon"><span>${icon}</span></div>` : ''}<div class="n">${esc(this.introTitle())}</div>${this.introPips()}${this.introHtml ? this.introHtml(this.round) : ''}</div>`;
    } else if (this.phase === 'reveal') {
      r.main.innerHTML = `<div class="rounds-reveal">${this.result?.html ?? ''}</div>`;
      this.decorateReveal(r.main);
    } else {
      r.main.innerHTML = `<div class="rounds-prompt">${this.promptHtml(this.round)}</div>`;
    }
    r.timer.hidden = this.phase !== 'answer' && this.phase !== 'closing';
    if (this.phase !== 'answer') r.secs.hidden = true;
    if (this.phase === 'answer') this.renderTimer(this.deadline - this.ctx.now());
    this.renderStatus();
  }

  /** Anzeigetafel oben rechts. before = Punktestand vorher → hochzählen, Gewinne zeigen, umsortieren. */
  renderScores(before = null) {
    const box = this.refs.scores;
    if (box.childElementCount !== this.players.length) {
      box.innerHTML = this.players
        .map((p) => `<span class="chip" data-id="${esc(p.id)}">${avatarHtml(p, 38)}<span class="cn">${esc(p.name)}</span> <b class="cs">${this.scores[p.id]}</b><span class="chip-gain"></span></span>`)
        .join('');
    }
    const chips = new Map([...box.children].map((el) => [el.dataset.id, el]));
    const sorted = [...this.players].sort((a, b) => this.scores[b.id] - this.scores[a.id]);
    // FLIP: alte Positionen merken, umsortieren, dann sanft an den neuen Platz gleiten
    const animate = !!before && typeof box.animate === 'function';
    const scale = animate ? box.getBoundingClientRect().width / (box.offsetWidth || 1) || 1 : 1;
    const first = animate ? new Map([...chips].map(([id, el]) => [id, el.getBoundingClientRect().left])) : null;
    sorted.forEach((p, i) => {
      const el = chips.get(p.id);
      if (el && box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null);
    });
    for (const p of this.players) {
      const el = chips.get(p.id);
      if (!el) continue;
      const num = el.querySelector('.cs');
      const gain = before ? this.scores[p.id] - (before[p.id] ?? 0) : 0;
      if (gain > 0) {
        countUp(num, before[p.id] ?? 0, this.scores[p.id], 700);
        const g = el.querySelector('.chip-gain');
        g.textContent = `+${gain}`;
        restartAnim(el, 'got');
      } else num.textContent = String(this.scores[p.id]).replace('-', '−'); // typografisches Minus wie in den Zeilen
      el.classList.toggle('lead', sorted[0] === p && this.scores[p.id] > 0 && this.scores[p.id] > this.scores[sorted[1]?.id] );
      if (animate) {
        const dx = (first.get(p.id) - el.getBoundingClientRect().left) / scale;
        if (Math.abs(dx) > 1) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
  }

  renderStatus() {
    if (!this.refs) return;
    const box = this.refs.status;
    const showTicks = this.phase === 'answer' || this.phase === 'closing';
    // Einmal aufbauen, danach nur Zustände umschalten – so laufen die Häkchen-Animationen genau einmal
    if (box.childElementCount !== this.players.length) {
      box.innerHTML = this.players
        .map((p) => `<span class="rs-player" data-id="${esc(p.id)}"><span class="rs-av">${avatarHtml(p, 56)}<span class="rs-ok">✓</span></span><span class="nm">${esc(p.name)}</span><span class="rs-mark"></span></span>`)
        .join('');
    }
    this.players.forEach((p, i) => {
      const el = box.children[i];
      const a = this.answers[p.id];
      const done = showTicks && !!a?.final;
      el.classList.toggle('off', !this.ctx.isConnected(p.id));
      el.classList.toggle('done', done);
      el.classList.toggle('waiting', showTicks && !a?.final);
      const custom = showTicks && !a?.final ? this.statusMark?.(p.id) : null; // Spiele dürfen eigene Zwischenstände zeigen
      const mark = !showTicks ? '' : a?.final ? '<span class="tick">fertig</span>' : custom ?? (a ? `<span class="tries">${a.tries}×</span>` : '<span class="dots"><i></i><i></i><i></i></span>');
      const m = el.lastElementChild;
      if (m.dataset.v !== mark) {
        m.dataset.v = mark;
        m.innerHTML = mark;
        if (a && !a.final && showTicks) restartAnim(el, 'miss');
      }
    });
  }

  renderTimer(left) {
    const total = this.answerMs(this.round);
    const t = this.refs.timer;
    t.firstElementChild.style.transform = `scaleX(${Math.min(1, Math.max(0, left / total))})`;
    t.classList.toggle('low', left < 5000);
    const secs = this.refs.secs;
    const show = this.phase === 'answer' && left <= 10_000 && left > 0;
    secs.hidden = !show;
    if (show) {
      const s = String(Math.ceil(left / 1000));
      if (secs.textContent !== s) {
        secs.textContent = s;
        secs.classList.toggle('low', left <= 5000);
        restartAnim(secs, 'beat');
      }
    }
  }

  /** Auflösung inszenieren: beste Zeilen markieren, Zähler starten. */
  decorateReveal(main) {
    const rows = [...main.querySelectorAll('.rr[data-gain]')];
    const best = Math.max(0, ...rows.map((r) => Number(r.dataset.gain) || 0));
    if (best > 0) for (const r of rows) if (Number(r.dataset.gain) === best) r.classList.add('best');
    for (const el of main.querySelectorAll('[data-count-to]')) {
      const to = Number(el.dataset.countTo);
      const fmt = el.dataset.countYear ? (v) => String(Math.round(v)) : (v) => v.toLocaleString('de-DE', { maximumFractionDigits: Number(el.dataset.countDec ?? 0) });
      // Jahreszahlen rollen nur die letzten Jahrhunderte hoch, alles andere ab 0
      const from = el.dataset.countYear ? Math.max(0, Math.round(to - Math.max(60, Math.abs(to) * 0.12))) : 0;
      el.textContent = fmt(from);
      this.ctx.after(Number(el.dataset.countDelay) || 0, () => countUp(el, from, to, Number(el.dataset.countMs) || 1100, fmt));
    }
  }

  /** Punkte als kleine Münzen von der Auflösung zur Anzeigetafel fliegen lassen. @returns {boolean} */
  flyPoints(gains) {
    const stage = this.ctx.stage;
    if (this.phase !== 'reveal' || typeof stage.animate !== 'function') return false;
    const base = stage.getBoundingClientRect();
    const scale = base.width / (stage.offsetWidth || 1) || 1;
    let flew = false;
    for (const src of this.refs.main.querySelectorAll('[data-gain-for]')) {
      const id = src.dataset.gainFor;
      const pts = Number(src.dataset.gainPts ?? gains[id] ?? 0);
      const chip = this.refs.scores.querySelector(`.chip[data-id="${CSS.escape(id)}"]`);
      if (pts <= 0 || !chip) continue;
      const a = src.getBoundingClientRect();
      const b = chip.getBoundingClientRect();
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
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.45}px), calc(-50% + ${dy * 0.45 - 140}px)) scale(1.25)`, opacity: 1, offset: 0.45 },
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
    return `<div class="rr ${g > 0 ? 'win' : ''}" data-gain="${g}">${avatarHtml(p, 52)}<span class="nm">${esc(p.name)}</span><span class="val">${text}</span><span class="gain" ${g > 0 ? `data-gain-for="${esc(id)}"` : ''}>${g > 0 ? `+${g}` : ''}</span></div>`;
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

/**
 * Zahlenstrahl-HTML (auch für Zeitgefühl). marks: [{p: Spieler, at: 0–100 (%), best}] – die Liste ist
 * nach Nähe sortiert; die Weitesten schießen zuerst los, der Beste zuletzt.
 */
export function scaleHtml(marks, [left, right], at = 0) {
  const W = 1400; // Breite von .est-scale in px
  const html = marks
    .map((m, i) => {
      const row = i % 2;
      const k = marks.length - 1 - i;
      return `<div class="est-mark ${row ? 'down' : ''} ${m.best ? 'best' : ''}" style="left:${m.at.toFixed(2)}%;--needle:${m.p.color};--row:${row};--k:${k};--dx:${(((50 - m.at) / 100) * W).toFixed(0)}px">${avatarHtml(m.p, 50)}</div>`;
    })
    .join('');
  return `<div class="est-scale" style="--sd:${at}s"><div class="line"></div><div class="target"></div>${html}
    <span class="lbl l">${left}</span><span class="lbl r">${right}</span></div>`;
}

/** Zahl in el von → bis hochzählen (requestAnimationFrame, nur Text). */
export function countUp(el, from, to, ms = 900, fmt = (v) => String(Math.round(v))) {
  if (!el) return;
  const raf = globalThis.requestAnimationFrame;
  if (!raf || from === to) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    const e = 1 - (1 - k) ** 3;
    el.textContent = fmt(k >= 1 ? to : from + (to - from) * e);
    if (k < 1 && el.isConnected) raf(step);
  };
  raf(step);
}

/** CSS-Animation per Klasse neu starten. */
function restartAnim(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
