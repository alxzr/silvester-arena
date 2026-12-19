// Zeitgefühl – wer stoppt die unsichtbare Uhr am genauesten? (TV-Seite)
import { RoundGame, ROW_STEP, scaleHtml } from '../kit/rounds.js';
import { scoreTimes, planRounds, fmtSec, precisionLabel } from './logic.js';
import { lowestOf } from '../../core/highlights.js';

const ROUNDS = [5, 8, 12];

export default {
  id: 'timing',
  title: 'Zeitgefühl',
  icon: '⏱️',
  blurb: 'Stoppuhr starten, sie verschwindet – und genau bei der Zielzeit stoppen. Wer hat die beste innere Uhr?',
  rules: ["Am Handy auf START tippen – die Uhr läuft und verschwindet nach ein paar Sekunden.", "Bei der Zielzeit (oder bei 0 im Countdown) auf STOPP tippen – im Kopf mitzählen!", "Je genauer, desto mehr Punkte – unter 0,05 s: Punktlandung! Die Genauesten (max. 1 s daneben) kriegen +1."],
  minPlayers: 1,
  maxPlayers: 4,
  options: [
    { key: 'rounds', label: 'Runden', choices: ROUNDS.map((n) => ({ value: n, label: String(n) })), default: 8 },
  ],
  create: (ctx) => new TimingTv(ctx),
};

class TimingTv extends RoundGame {
  constructor(ctx) {
    super(ctx, { title: 'Zeitgefühl', icon: '⏱️', answerMs: 30000, revealMs: 8000, className: 'timing' });
    this.count = ROUNDS.includes(ctx.options.rounds) ? ctx.options.rounds : 8;
    this.errors = {}; // id → Summe der Abweichungen
    this.played = {}; // id → Anzahl Runden mit Zeit
    this.running = new Set(); // Stoppuhr läuft, noch nicht gestoppt
  }

  openAnswers() {
    this.running.clear();
    super.openAnswers();
  }

  onMessage(id, msg) {
    if (msg.action === 'started') {
      if (this.phase !== 'answer' || msg.round !== this.index || this.answers[id]) return;
      this.running.add(id);
      // Wer spät startet, wird nicht mitten im Zählen abgeschnitten
      const later = this.ctx.now() + (this.round.target * 2 + 6) * 1000;
      if (later > this.deadline) {
        this.deadline = later;
        this.syncEveryone(); // Timer-Leisten der Handys mitziehen (laufende Stoppuhren bleiben erhalten)
      }
      return;
    }
    if (msg.action === 'answer') this.running.delete(id);
    super.onMessage(id, msg);
    // Abgelehnt (z. B. unplausible Zeit) → Handy bekommt die Eingabe neu statt „Gestoppt ✓“ zu hängen
    if (msg.action === 'answer' && this.phase === 'answer' && msg.round === this.index && !this.answers[id]) this.syncPlayer(id);
  }

  /** Nicht auflösen, solange noch eine Stoppuhr läuft (auch bei kurz gesperrtem Handy). */
  checkAllIn() {
    if ([...this.running].some((id) => !this.answers[id]?.final)) return;
    super.checkAllIn();
  }

  onPause() {
    this.running.clear(); // Handys setzen ihre Uhr bei Pause zurück
  }

  buildRounds() {
    return planRounds(this.count);
  }

  /** Zielzeit plus Luft zum Starten. */
  answerMs(r) {
    return (r.target + 22) * 1000;
  }

  introHtml(r) {
    return `<div class="sub">${r.mode === 'down' ? '🎆 Countdown-Runde' : r.visible ? `Die Uhr verschwindet nach ${r.visible} s` : '🙈 Blind – die Uhr ist von Anfang an unsichtbar'}</div>`;
  }

  promptHtml(r) {
    const goal = r.mode === 'down'
      ? `<div class="tm-goal">Countdown ab <b class="gold">${r.target}</b></div><div class="tm-sub">Tippe genau bei <b>0</b> – Mitternacht!</div>`
      : `<div class="tm-goal">Stoppe bei <b class="gold">${fmtSec(r.target)} s</b></div>`;
    const hide = r.visible ? `🙈 Die Uhr verschwindet nach ${r.visible} s` : '🙈 Die Uhr ist unsichtbar – nur zählen!';
    return `${goal}<div class="tm-hide">${hide}</div><div class="hint">Am Handy START tippen, wenn du bereit bist</div>`;
  }

  inputView(r) {
    return { view: 'timing.play', target: r.target, visible: r.visible, mode: r.mode };
  }

  checkAnswer(r, id, value) {
    const t = Number(value);
    if (!Number.isFinite(t) || t <= 0.3 || t >= r.target * 4 + 5) return null;
    // Das Handy kann nicht länger gestoppt haben, als die Runde (ohne Pausen) offen ist
    const open = (this.ctx.now() - this.startedAt) / 1000;
    return t <= open + 1.5 ? { ok: true, final: true } : null;
  }

  score(r, answers) {
    const times = Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, Number(a.value)]));
    const { gains, order } = scoreTimes(r.target, times);
    for (const o of order) {
      this.errors[o.id] = (this.errors[o.id] ?? 0) + o.err;
      this.played[o.id] = (this.played[o.id] ?? 0) + 1;
    }
    const down = r.mode === 'down';
    const late = (o) => o.time >= r.target;
    const shown = (o) => (down
      ? (o.err < 0.005 ? 'genau bei 0' : `${fmtSec(o.err)} s ${late(o) ? 'nach' : 'vor'} 0`)
      : `${fmtSec(o.time)} s <span class="muted">(${late(o) ? '+' : '−'}${fmtSec(o.err)})</span>`);
    const rows = order
      .map((o) => this.resultRow(o.id, `${shown(o)}${o.best ? ' <span class="gold">· am genauesten!</span>' : ''}`, o.points))
      .join('');
    const span = Math.max(1, ...order.map((o) => o.err));
    const pos = (o) => 50 + Math.max(-1, Math.min(1, (o.time - r.target) / span)) * 38;
    const n = order.length;
    const rowsAt = 0.55 + n * 0.14 + 0.5;
    const scale = n ? scaleHtml(order.map((o) => ({ p: this.byId[o.id], at: pos(o), best: o.best })), ['zu früh', 'zu spät'], 0.1) : '';
    const lines = {};
    for (const o of order) {
      const label = precisionLabel(o.err);
      const what = down ? `Du hast ${fmtSec(o.err)} s ${late(o) ? 'nach' : 'vor'} 0 getippt` : `Du: ${fmtSec(o.time)} s statt ${fmtSec(r.target)} s – ${late(o) ? 'zu spät' : 'zu früh'} um ${fmtSec(o.err)} s`;
      lines[o.id] = `${what}${label ? ` · ${label}` : ''}`;
    }
    const silent = this.players.filter((p) => !(p.id in times)).map((p) => this.name(p.id));
    const html = `
      <div class="tm-target">${r.mode === 'down' ? `Countdown ab ${r.target} · Ziel: <b class="gold">0</b>` : `Ziel: <b class="gold">${fmtSec(r.target)} s</b>`}</div>
      ${scale}
      ${rows ? `<div class="rr-list" style="--rr-base:${rowsAt.toFixed(2)}s">${rows}</div>` : '<div class="note">Niemand hat gestoppt.</div>'}
      ${silent.length ? `<div class="note">Keine Zeit: ${silent.join(', ')}</div>` : ''}`;
    const revealDelayMs = n ? Math.round((rowsAt + (n - 1) * ROW_STEP + 0.6) * 1000) : 0;
    return { gains, html, lines, revealDelayMs };
  }

  highlights() {
    // Innere Uhr: kleinste durchschnittliche Abweichung, nur wer mind. die Hälfte der Runden gestoppt hat
    const avg = {};
    for (const [id, n] of Object.entries(this.played)) if (n >= Math.ceil(this.rounds.length / 2)) avg[id] = this.errors[id] / n;
    if (Object.keys(avg).length < 2) return [];
    return lowestOf(avg).map((id) => ({ id, icon: '⏱️', title: 'Innere Uhr', text: `${this.byId[id].name} lag im Schnitt nur ${fmtSec(avg[id])} s daneben` }));
  }
}
